# Speaks a sentence into a WAV file with Windows' own voice (16 kHz, mono), so
# dictation can be tested end to end without a person at the microphone.
#
#   powershell -NoProfile -File tests/helpers/speak.ps1 -Text "open the calculator" -Out speech.wav
param([string]$Text, [string]$Out)
Add-Type -AssemblyName System.Speech
$voice = New-Object System.Speech.Synthesis.SpeechSynthesizer
$format = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
$voice.SetOutputToWaveFile($Out, $format)
$voice.Speak($Text)
$voice.Dispose()
