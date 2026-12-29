"""Single-pass, bounded-memory RelayVSR + RIFE video enhancement.

The source video is decoded from disk with FFmpeg. RelayVSR retains only keyframes
and one decode window; RIFE sees one adjacent frame pair at a time; every output
frame is immediately written to the final FFmpeg encoder.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import uuid
from collections.abc import Mapping
from fractions import Fraction
from pathlib import Path


def _ffmpeg() -> str:
    path = os.environ.get("VHS_FORCE_FFMPEG_PATH") or shutil.which("ffmpeg")
    if not path:
        try:
            from imageio_ffmpeg import get_ffmpeg_exe
            path = get_ffmpeg_exe()
        except Exception:
            path = None
    if not path:
        raise RuntimeError("FFmpeg was not found. Install FFmpeg or set VHS_FORCE_FFMPEG_PATH.")
    return path


def _write_frames_video(frames, fps: float, path: str) -> tuple[int, int, int]:
    """Write a ComfyUI IMAGE batch to a temporary FFV1 video one frame at a time."""
    import math
    import numpy as np

    fps = float(fps)
    if not math.isfinite(fps) or fps <= 0:
        raise ValueError(f"Input FPS must be a finite positive number; received {fps!r}.")

    if not hasattr(frames, "shape") or len(frames.shape) != 4:
        raise ValueError("frames must be a ComfyUI IMAGE batch with shape [B, H, W, C].")
    frame_count, height, width, channels = map(int, frames.shape)
    if frame_count < 1 or height < 1 or width < 1 or channels not in (3, 4):
        raise ValueError(f"Unsupported IMAGE batch shape: {tuple(frames.shape)}.")

    encoder = subprocess.Popen(
        [
            _ffmpeg(), "-hide_banner", "-loglevel", "error", "-y",
            "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{width}x{height}",
            "-framerate", f"{fps:.12g}", "-i", "-",
            "-an", "-c:v", "ffv1", "-level", "3", "-pix_fmt", "bgr0", path,
        ],
        stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE,
    )
    try:
        for index in range(frame_count):
            frame = frames[index].detach().to(device="cpu", dtype=__import__("torch").float32)
            frame = frame[..., :3].clamp(0.0, 1.0).mul(255.0).round().to(
                dtype=__import__("torch").uint8
            ).contiguous()
            encoder.stdin.write(frame.numpy().tobytes())
        encoder.stdin.close()
        stderr = encoder.stderr.read().decode("utf-8", errors="replace")
        if encoder.wait() != 0:
            raise RuntimeError(f"Could not stage IMAGE frames to a lossless video: {stderr[-2000:]}")
    except BaseException:
        if encoder.poll() is None:
            encoder.kill()
        encoder.wait()
        raise
    finally:
        if encoder.stdin and not encoder.stdin.closed:
            encoder.stdin.close()
        if encoder.stderr:
            encoder.stderr.close()
    return frame_count, width, height


def _write_audio_wav(audio, path: str) -> None:
    """Write a ComfyUI AUDIO object to a temporary PCM16 WAV file."""
    import wave
    import numpy as np

    if not isinstance(audio, Mapping) or "waveform" not in audio or "sample_rate" not in audio:
        raise ValueError(
            "audio must be a ComfyUI AUDIO mapping with waveform and sample_rate."
        )
    waveform = audio["waveform"]
    sample_rate = int(audio["sample_rate"])
    if sample_rate <= 0:
        raise ValueError(f"Audio sample rate must be positive; received {sample_rate}.")
    if waveform.ndim != 3 or waveform.shape[0] < 1 or waveform.shape[1] < 1:
        raise ValueError("AUDIO waveform must have shape [B, C, T] with at least one sample.")
    # ComfyUI AUDIO commonly uses [1, channels, samples]. Use the first batch item.
    samples = waveform[0].detach().to(device="cpu", dtype=__import__("torch").float32)
    samples = samples.clamp(-1.0, 1.0).mul(32767.0).round().to(
        dtype=__import__("torch").int16
    ).transpose(0, 1).contiguous().numpy()
    with wave.open(path, "wb") as output:
        output.setnchannels(int(waveform.shape[1]))
        output.setsampwidth(2)
        output.setframerate(sample_rate)
        output.writeframes(samples.tobytes())


def _probe(path: str) -> tuple[int, int, float, int | None]:
    ffmpeg = _ffmpeg()
    ffprobe = shutil.which("ffprobe")
    if ffprobe:
        result = subprocess.run(
            [ffprobe, "-v", "error", "-select_streams", "v:0",
             "-show_entries", "stream=width,height,avg_frame_rate,r_frame_rate,nb_frames:stream_side_data=rotation",
             "-of", "json", path],
            capture_output=True, text=True, check=False,
        )
        if result.returncode == 0:
            streams = json.loads(result.stdout).get("streams", [])
            if streams:
                stream = streams[0]
                rate = stream.get("avg_frame_rate") or stream.get("r_frame_rate") or "24/1"
                try:
                    fps = float(Fraction(rate))
                except (ValueError, ZeroDivisionError):
                    fps = 24.0
                try:
                    count = int(stream["nb_frames"])
                except (KeyError, TypeError, ValueError):
                    count = None
                width, height = int(stream["width"]), int(stream["height"])
                # FFmpeg autorotates decoded frames by default. Probe reports the
                # coded dimensions, so account for quarter-turn display rotation.
                rotation = 0.0
                for side_data in stream.get("side_data_list", []):
                    if "rotation" in side_data:
                        try:
                            rotation = float(side_data["rotation"])
                        except (TypeError, ValueError):
                            pass
                        break
                if abs(abs(rotation) % 180.0 - 90.0) < 1.0:
                    width, height = height, width
                return width, height, fps, count

    result = subprocess.run([ffmpeg, "-hide_banner", "-i", path], capture_output=True, text=True)
    banner = result.stderr
    for line in banner.splitlines():
        if "Video:" not in line:
            continue
        size = re.search(r"\b(\d{2,5})x(\d{2,5})\b", line)
        rate = re.search(r"([\d.]+)\s+fps", line) or re.search(r"([\d.]+)\s+tbr", line)
        if size:
            return int(size.group(1)), int(size.group(2)), float(rate.group(1)) if rate else 24.0, None
    raise ValueError(f"No video stream found in: {path}")


class _FrameReader:
    """FFmpeg raw RGB reader; one uint8 frame is yielded at a time."""

    def __init__(self, path: str, width: int, height: int):
        self.width, self.height = width, height
        self.frame_bytes = width * height * 3
        import tempfile
        self.stderr_file = tempfile.TemporaryFile()
        self.proc = subprocess.Popen(
            [_ffmpeg(), "-v", "error", "-i", path, "-map", "0:v:0",
             "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
            stdout=subprocess.PIPE, stderr=self.stderr_file,
        )

    def __iter__(self):
        import numpy as np
        import torch
        while True:
            raw = self.proc.stdout.read(self.frame_bytes)
            if not raw:
                break
            if len(raw) != self.frame_bytes:
                raise RuntimeError("FFmpeg returned an incomplete video frame.")
            yield torch.from_numpy(np.frombuffer(raw, dtype=np.uint8).reshape(
                self.height, self.width, 3).copy())
        return_code = self.proc.wait()
        self.stderr_file.seek(0)
        stderr = self.stderr_file.read().decode("utf-8", errors="replace")
        if return_code != 0:
            raise RuntimeError(
                f"FFmpeg video decoding failed (exit code {return_code}): {stderr[-2000:]}"
            )

    def close(self):
        if self.proc.poll() is None:
            self.proc.kill()
        self.proc.wait()
        if self.proc.stdout:
            self.proc.stdout.close()
        if self.stderr_file:
            self.stderr_file.close()


def _scan_video(path: str, width: int, height: int, keep_keyframes: bool):
    if keep_keyframes:
        import comfy.ldm.wan.model_vsr as model_vsr
    reader = _FrameReader(path, width, height)
    keyframes = {}
    count = 0
    last = None
    try:
        for index, frame in enumerate(reader):
            if keep_keyframes and index % model_vsr.RELAY_KEYFRAME_INTERVAL == 0:
                keyframes[index] = frame
            last = frame
            count = index + 1
    finally:
        reader.close()
    if count == 0:
        raise ValueError("The input video contains no decodable frames.")
    if keep_keyframes:
        keyframes[count - 1] = last
    return count, keyframes


def _sample_relayvsr(model, keyframes, frame_count, width, height, seed):
    import torch
    import comfy.model_management as mm
    import comfy.sample
    import comfy.ldm.wan.model_vsr as model_vsr
    diffusion_model = model.model.diffusion_model
    indices = model_vsr.relay_keyframes(frame_count)
    images = torch.stack([keyframes[i] for i in indices]).float().div_(255.0)
    positive = [[diffusion_model.positive_conditioning.unsqueeze(0).clone(),
                 {"lq_images": images}]]
    latent_size = model_vsr.relay_latent_size(height, width, diffusion_model.latent_stride)
    latent = torch.zeros(
        [1, model.model.latent_format.latent_channels, len(indices), *latent_size],
        device=mm.intermediate_device(),
    )
    noise = comfy.sample.prepare_noise(latent, seed)
    # CFG=1 makes the negative branch mathematically irrelevant; matching the
    # positive conditioning avoids inventing a text-negative conditioning path.
    sampled = comfy.sample.sample(
        model, noise, 1, 1.0, "euler", "simple", positive, positive, latent,
        seed=seed, disable_pbar=False,
    )
    return {"samples": sampled}, indices


def _relayvsr_stream(path, frame_count, width, height, samples, indices, vae, detail):
    import torch
    import torch.nn.functional as F
    import comfy.model_management as mm
    decoder = vae.first_stage_model
    if not hasattr(decoder, "prepare_condition") or not hasattr(decoder, "decode_frame"):
        raise ValueError("The connected VAE is not a RelayVSR Flash VAE.")
    mm.load_models_gpu([vae.patcher])
    device = vae.device
    x = samples["samples"].to(device=device, dtype=vae.vae_dtype)
    batch, _, key_count, latent_h, latent_w = x.shape
    if key_count != len(indices):
        raise ValueError(f"Latent has {key_count} keyframes; source video requires {len(indices)}.")
    scale = decoder.upscale_factor
    output_width, output_height = width * scale, height * scale
    reader = _FrameReader(path, width, height)
    frame_iter = iter(reader)
    freqs = decoder.grid_rope(0, latent_h, latent_w, device)
    freqs_past = decoder.grid_rope(-1, latent_h, latent_w, device)
    depth = len(decoder.backbone.blocks)
    written = 0
    try:
        with torch.inference_mode():
            start_condition = decoder.prepare_condition(x[:, :, 0], freqs)
            windows = list(zip(indices, indices[1:]))
            if not windows:
                windows = [(indices[0], indices[0])]
            for window_index, (first, last) in enumerate(windows):
                mm.throw_exception_if_processing_interrupted()
                # The first window starts at frame zero. Each later window
                # starts with the previous window's final frame, then reads
                # exactly the new frames through this window's ending keyframe.
                try:
                    source_window = [next(frame_iter)] if window_index == 0 else [previous_frame]
                    for _ in range(last - first):
                        source_window.append(next(frame_iter))
                except StopIteration:
                    raise RuntimeError("Input video ended before the RelayVSR window was complete.")
                end_condition = decoder.prepare_condition(
                    x[:, :, min(window_index + 1, key_count - 1)], freqs
                )
                condition = list(zip(start_condition, end_condition))
                history = [None] * depth
                lq = torch.stack(source_window).to(device=device, dtype=torch.float32)
                lq = lq.movedim(-1, 1).div_(127.5).sub_(1.0)
                lq = F.pad(
                    lq,
                    (0, latent_w * decoder.latent_stride - width,
                     0, latent_h * decoder.latent_stride - height),
                    mode="replicate",
                )
                for local_index in range(len(source_window)):
                    decoded, history = decoder.decode_frame(
                        lq[local_index:local_index + 1].expand(batch, -1, -1, -1),
                        x.dtype, freqs, freqs_past, condition, history, detail,
                    )
                    if window_index == 0 or local_index > 0:
                        pixels = decoded[:, :, :output_height, :output_width]
                        pixels = pixels.add(1.0).div_(2.0).clamp_(0.0, 1.0)
                        frame = pixels[0].mul(255.0).round_().to(torch.uint8)
                        yield frame.permute(1, 2, 0).contiguous().cpu()
                        written += 1
                previous_frame = source_window[-1]
                start_condition = end_condition
        if written != frame_count:
            raise RuntimeError(f"RelayVSR produced {written} frames; expected {frame_count}.")
    finally:
        reader.close()


def _load_rife(checkpoint: str, dtype_name: str):
    import torch
    import folder_paths
    import comfy.model_management as mm
    from .rife_arch import IFNet

    try:
        candidate = folder_paths.get_full_path_or_raise("frame_interpolation", checkpoint)
    except Exception as exc:
        available = [
            name for name in folder_paths.get_filename_list("frame_interpolation")
            if name.lower().endswith((".pth", ".safetensors"))
        ]
        if not available:
            raise FileNotFoundError(
                "No RIFE .pth or .safetensors checkpoints were found in "
                "ComfyUI/models/frame_interpolation/."
            ) from exc
        raise FileNotFoundError(
            f"Frame interpolation checkpoint is no longer available: {checkpoint}. "
            "Refresh the node's model list and select an existing checkpoint."
        ) from exc

    device = mm.get_torch_device()
    dtype = {"float32": torch.float32, "float16": torch.float16}[dtype_name]
    model = IFNet(arch_ver="4.26")
    if candidate.lower().endswith(".safetensors"):
        try:
            from safetensors.torch import load_file
        except ImportError as exc:
            raise RuntimeError(
                "Loading .safetensors RIFE checkpoints requires the safetensors package."
            ) from exc
        state = load_file(candidate, device="cpu")
    else:
        state = torch.load(candidate, map_location="cpu", weights_only=True)
    if isinstance(state, dict) and "state_dict" in state:
        state = state["state_dict"]
    state = {key.removeprefix("module."): value for key, value in state.items()}

    # Some RIFE 4.26 checkpoints serialize the five IFNet blocks through a
    # ModuleList ("blocks.0" ... "blocks.4"), while this implementation names
    # the same modules individually ("block0" ... "block4").
    if any(re.match(r"^blocks\.\d+\.", key) for key in state):
        remapped_state = {}
        for key, value in state.items():
            match = re.match(r"^blocks\.(\d+)\.(.*)$", key)
            mapped_key = f"block{match.group(1)}.{match.group(2)}" if match else key
            if mapped_key in remapped_state:
                raise RuntimeError(
                    f"RIFE checkpoint contains duplicate parameters after key "
                    f"normalization: {mapped_key}"
                )
            remapped_state[mapped_key] = value
        state = remapped_state

    # Keep strict loading: a naming conversion must never hide missing weights
    # or tensor-shape mismatches.
    model.load_state_dict(state, strict=True)
    model.eval().to(device=device, dtype=dtype)
    return model, device, dtype


def _interpolate(model, device, dtype, first, second, timestep):
    import torch
    a = first.permute(2, 0, 1).unsqueeze(0).to(device=device, dtype=dtype).div_(255.0)
    b = second.permute(2, 0, 1).unsqueeze(0).to(device=device, dtype=dtype).div_(255.0)
    t = torch.tensor([timestep], device=device, dtype=dtype).view(1, 1, 1, 1)
    with torch.inference_mode():
        result = model(a, b, t, [16, 8, 4, 2, 1], fastmode=True, ensemble=False)
    return result[0].clamp_(0, 1).mul_(255).round_().to(torch.uint8).permute(1, 2, 0).cpu()


def _stream_target_rate(frames, source_fps, target_fps, frame_count, rife):
    """Map output timestamps to source positions; only adjacent frames are retained."""
    iterator = iter(frames)
    try:
        previous = next(iterator)
    except StopIteration:
        return
    output_count = max(1, round(frame_count * target_fps / source_fps))
    next_output = 0
    for source_index in range(frame_count - 1):
        try:
            current = next(iterator)
        except StopIteration:
            raise RuntimeError("Enhanced frame stream ended unexpectedly.")
        while next_output < output_count:
            position = next_output * source_fps / target_fps
            if position > source_index + 1 + 1e-8:
                break
            fraction = position - source_index
            if fraction <= 1e-8:
                output = previous
            elif fraction >= 1.0 - 1e-8:
                output = current
            else:
                output = _interpolate(rife[0], rife[1], rife[2], previous, current, fraction)
            yield output
            next_output += 1
        previous = current
    while next_output < output_count:
        yield previous
        next_output += 1


class ZZStreamingVideoEnhance:
    """Stream video through optional RelayVSR and/or RIFE and encode directly to disk."""

    @classmethod
    def INPUT_TYPES(cls):
        import folder_paths

        rife_checkpoints = [
            name for name in folder_paths.get_filename_list("frame_interpolation")
            if name.lower().endswith((".pth", ".safetensors"))
        ]
        return {
            "required": {
                "upscale": ("BOOLEAN", {"default": True}),
                "interpolate": ("BOOLEAN", {"default": True}),
                "target_fps": ("FLOAT", {"default": 60.0, "min": 1.0, "max": 240.0, "step": 1.0}),
                "fps": ("FLOAT", {"default": 24.0, "min": 0.1, "max": 240.0, "step": 0.1, "tooltip": "Source frame rate for IMAGE frames input. This is not the target output FPS."}),
                "detail": ("FLOAT", {"default": 1.0, "min": 0.0, "max": 1.0, "step": 0.01}),
                "rife_checkpoint": (rife_checkpoints, {"tooltip": "Select a RIFE 4.26 .pth or .safetensors checkpoint from ComfyUI/models/frame_interpolation/."}),
                "rife_precision": (["float16", "float32"], {"default": "float16"}),
                "codec": (["libx264", "libx265"], {"default": "libx264"}),
                "crf": ("INT", {"default": 18, "min": 0, "max": 51, "step": 1}),
                "preset": (["ultrafast", "superfast", "veryfast", "faster", "fast", "medium", "slow", "slower", "veryslow"], {"default": "medium"}),
                "filename_prefix": ("STRING", {"default": "ZZ/video_enhance"}),
                "seed": ("INT", {"default": 0, "min": 0, "max": 0xffffffffffffffff}),
            },
            "optional": {
                "video": ("VIDEO", {"tooltip": "Takes priority over frames, audio and fps when connected."}),
                "frames": ("IMAGE", {"tooltip": "IMAGE batch input used when video is not connected."}),
                "audio": ("AUDIO", {"tooltip": "Optional audio for frames input; ignored when video is connected."}),
                "model": ("MODEL",),
                "vae": ("VAE",),
            },
        }

    RETURN_TYPES = ("FLOAT", "INT", "INT")
    RETURN_NAMES = ("fps", "width", "height")
    FUNCTION = "run"
    CATEGORY = "ZZ/Video"
    OUTPUT_NODE = True
    DESCRIPTION = (
        "Bounded-memory video enhancement from VIDEO or IMAGE/AUDIO inputs. "
        "Frames are staged to a temporary lossless file; enhanced output is streamed to FFmpeg."
    )

    def run(
        self, upscale, interpolate, target_fps, detail,
        rife_checkpoint, rife_precision, codec, crf, preset, filename_prefix,
        seed, video=None, frames=None, audio=None, fps=24.0, model=None, vae=None,
    ):
        import tempfile
        with tempfile.TemporaryDirectory(prefix="zz_streaming_video_") as temp_dir:
            return self._run_impl(
                upscale, interpolate, target_fps, detail, rife_checkpoint,
                rife_precision, codec, crf, preset, filename_prefix, seed,
                video, frames, audio, fps, model, vae, temp_dir,
            )

    def _run_impl(
        self, upscale, interpolate, target_fps, detail,
        rife_checkpoint, rife_precision, codec, crf, preset, filename_prefix,
        seed, video, frames, audio, fps, model, vae, temp_dir,
    ):
        import torch
        import folder_paths
        import comfy.model_management as mm

        if not upscale and not interpolate:
            raise ValueError("Enable at least one operation: upscale or interpolate.")
        if upscale and (model is None or vae is None):
            raise ValueError("RelayVSR upscale requires both MODEL and matching RelayVSR Flash VAE inputs.")

        audio_input_path = None
        if video is not None:
            if hasattr(video, "get_stream_source"):
                source_path = video.get_stream_source()
            elif isinstance(video, str):
                source_path = video
            else:
                raise ValueError("The connected VIDEO does not provide a supported stream source.")
            if isinstance(source_path, (str, os.PathLike)):
                path = os.path.abspath(os.path.expanduser(os.fspath(source_path)))
                if not os.path.isfile(path):
                    raise ValueError(f"Video source file does not exist: {path}")
            elif hasattr(source_path, "read"):
                path = os.path.join(temp_dir, "video_input.mkv")
                source_path.seek(0)
                with open(path, "wb") as output_file:
                    shutil.copyfileobj(source_path, output_file)
                source_path.seek(0)
            else:
                raise ValueError("The connected VIDEO does not provide a supported stream source.")
            audio_input_path = path
        elif frames is not None:
            path = os.path.join(temp_dir, "frames_input.mkv")
            _write_frames_video(frames, fps, path)
            if audio is not None:
                audio_input_path = os.path.join(temp_dir, "frames_audio.wav")
                _write_audio_wav(audio, audio_input_path)
        else:
            raise ValueError("Connect either video or frames. When both are connected, video takes priority.")
        width, height, source_fps, _ = _probe(path)
        frame_count, keyframes = _scan_video(path, width, height, keep_keyframes=upscale)

        samples = indices = None
        if upscale:
            samples, indices = _sample_relayvsr(model, keyframes, frame_count, width, height, seed)
            del keyframes

        rife = _load_rife(rife_checkpoint, rife_precision) if interpolate else None
        enhanced_frames = (
            _relayvsr_stream(path, frame_count, width, height, samples, indices, vae, detail)
            if upscale else _FrameReader(path, width, height)
        )
        reader = None
        if not upscale:
            reader = enhanced_frames
            enhanced_frames = iter(reader)

        output_fps = float(target_fps) if interpolate else source_fps
        output_dir, name, counter, subfolder, _ = folder_paths.get_save_image_path(
            filename_prefix, folder_paths.get_output_directory(), width, height
        )
        extension = "mp4"
        filename = f"{name}_{counter:05}_.{extension}"
        final_path = os.path.join(output_dir, filename)
        partial_path = os.path.join(output_dir, f".{uuid.uuid4().hex}.partial.{extension}")
        output_width = width * (vae.first_stage_model.upscale_factor if upscale else 1)
        output_height = height * (vae.first_stage_model.upscale_factor if upscale else 1)
        output_width -= output_width % 2
        output_height -= output_height % 2

        ffmpeg_args = [
            _ffmpeg(), "-hide_banner", "-loglevel", "error", "-y",
            "-f", "rawvideo", "-pix_fmt", "rgb24",
            "-s", f"{output_width}x{output_height}", "-framerate", f"{output_fps:.12g}",
            "-i", "-",
        ]
        # Declare every input before applying stream mapping or output options.
        # FFmpeg treats -map as an output option, so placing it before the audio
        # -i makes it bind to that input and fail with "Option map ... input".
        if audio_input_path is not None:
            ffmpeg_args.extend(["-i", audio_input_path])

        ffmpeg_args.extend(["-map", "0:v:0"])
        if audio_input_path is not None:
            ffmpeg_args.extend(["-map", "1:a?", "-c:a", "aac", "-b:a", "192k"])
        else:
            ffmpeg_args.append("-an")

        ffmpeg_args.extend([
            "-c:v", codec, "-crf", str(crf), "-preset", preset,
            "-pix_fmt", "yuv420p", "-movflags", "+faststart",
            "-t", f"{frame_count / source_fps:.12g}", partial_path,
        ])
        # Keep FFmpeg diagnostics in a file instead of a PIPE. If FFmpeg exits
        # early, Windows may report EINVAL while writing to its closed stdin;
        # a PIPE can also deadlock when stderr fills before we start reading it.
        stderr_path = os.path.join(temp_dir, "final_encoder_stderr.log")
        stderr_file = open(stderr_path, "w+b")
        encoder = subprocess.Popen(
            ffmpeg_args, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=stderr_file
        )
        written = 0
        try:
            if interpolate:
                output_stream = _stream_target_rate(enhanced_frames, source_fps, output_fps, frame_count, rife)
            else:
                output_stream = enhanced_frames
            with torch.inference_mode():
                for frame in output_stream:
                    mm.throw_exception_if_processing_interrupted()
                    # yuv420p requires even dimensions. Crop at most one edge
                    # pixel when the source has an odd width or height.
                    if frame.shape[1] < output_width or frame.shape[0] < output_height:
                        raise RuntimeError(
                            f"Output frame is {frame.shape[1]}x{frame.shape[0]}, expected at least "
                            f"{output_width}x{output_height}."
                        )
                    frame = frame[:output_height, :output_width].contiguous()
                    if frame.ndim != 3 or frame.shape[2] != 3:
                        raise RuntimeError(
                            f"FFmpeg expects RGB frames with shape [H, W, 3]; "
                            f"received {tuple(frame.shape)}."
                        )
                    try:
                        encoder.stdin.write(frame.numpy().tobytes())
                    except OSError as exc:
                        if encoder.stdin and not encoder.stdin.closed:
                            try:
                                encoder.stdin.close()
                            except OSError:
                                pass
                        if encoder.poll() is None:
                            encoder.kill()
                        return_code = encoder.wait()
                        stderr_file.flush()
                        stderr_file.seek(0)
                        stderr = stderr_file.read().decode("utf-8", errors="replace")
                        raise RuntimeError(
                            f"FFmpeg stopped while receiving output frame {written + 1}/"
                            f"{frame_count if not interpolate else 'interpolated'} "
                            f"(exit code {return_code}). FFmpeg stderr: {stderr[-4000:] or '<empty>'}"
                        ) from exc
                    written += 1
            encoder.stdin.close()
            return_code = encoder.wait()
            stderr_file.flush()
            stderr_file.seek(0)
            stderr = stderr_file.read().decode("utf-8", errors="replace")
            if return_code != 0:
                raise RuntimeError(f"FFmpeg encoding failed (exit code {return_code}): {stderr[-4000:]}")
            if written == 0:
                raise RuntimeError("No output frames were encoded.")
            os.replace(partial_path, final_path)
        except BaseException:
            if encoder.poll() is None:
                encoder.kill()
            encoder.wait()
            if os.path.exists(partial_path):
                os.remove(partial_path)
            raise
        finally:
            if hasattr(enhanced_frames, "close"):
                enhanced_frames.close()
            if reader is not None:
                reader.close()
            if encoder.stdin and not encoder.stdin.closed:
                encoder.stdin.close()
            stderr_file.close()
            if rife is not None:
                del rife
        return {
            "ui": {
                "images": [{"filename": filename, "subfolder": subfolder, "type": "output"}],
                "animated": (True,),
            },
            "result": (float(output_fps), int(output_width), int(output_height)),
        }


NODE_CLASS_MAPPINGS = {"ZZStreamingVideoEnhance": ZZStreamingVideoEnhance}
NODE_DISPLAY_NAME_MAPPINGS = {"ZZStreamingVideoEnhance": "ZZ Streaming Video Enhance"}
