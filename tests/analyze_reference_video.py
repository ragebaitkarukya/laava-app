"""
Frame-accurate measurement of the reference lesson video:
Desktop 2026.11.07 - 17.28.55.01.mp4 (22.0s to 43.0s, 30 fps)
"""

import os
import wave
import numpy as np
from PIL import Image

FRAMES_DIR = r'C:\Users\GC\.gemini\antigravity\brain\9db043d4-d094-4a78-9219-d9623839f3d8\reference_video_30fps'
AUDIO_PATH = r'C:\Users\GC\.gemini\antigravity\brain\9db043d4-d094-4a78-9219-d9623839f3d8\lesson_audio.wav'

# Load audio waveform
spf = wave.open(AUDIO_PATH, "r")
signal = spf.readframes(-1)
signal = np.frombuffer(signal, dtype=np.int16)
fs = spf.getframerate()
audio_duration = len(signal) / fs
print(f"Audio duration: {audio_duration:.2f}s, sample rate: {fs}")

# Compute audio RMS energy in 100ms windows
window_size = int(fs * 0.1)
audio_energy = []
for i in range(0, len(signal), window_size):
    chunk = signal[i:i+window_size]
    rms = np.sqrt(np.mean(chunk.astype(float)**2)) if len(chunk) > 0 else 0
    audio_energy.append((i / fs, rms))

# Frame analysis (30 fps)
frame_files = sorted(os.listdir(FRAMES_DIR))
total_frames = len(frame_files)
print(f"Analyzing {total_frames} frames...")

# Track pixel intensity in regions of interest
# 1. Card shell detection: top title area, main canvas area
card_appeared_frame = None
card_closed_frame = None

# Let's inspect differences frame-to-frame to find key milestones
frame_diffs = []
prev_img = None

for idx, fname in enumerate(frame_files):
    fpath = os.path.join(FRAMES_DIR, fname)
    im = Image.open(fpath).convert('L')
    arr = np.array(im)
    
    if prev_img is not None:
        diff = np.mean(np.abs(arr.astype(float) - prev_img.astype(float)))
        frame_diffs.append((idx, idx / 30.0, diff))
    prev_img = arr

# Find major transition points
print("\n--- Key Transition Moments ---")
for idx, sec, diff in frame_diffs:
    if diff > 5.0:
        print(f"Major change at frame {idx:04d} ({sec:6.2f}s relative, {22.0+sec:6.2f}s abs): diff={diff:.2f}")
