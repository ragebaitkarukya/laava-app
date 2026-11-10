Add-Type -AssemblyName System.Speech
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$words = New-Object System.Collections.ArrayList

$handler = [System.EventHandler[System.Speech.Synthesis.SpeakProgressEventArgs]]{
    param($sender, $e)
    $words.Add([PSCustomObject]@{
        Word = $e.Text
        AudioPositionMs = [math]::Round($e.AudioPosition.TotalMilliseconds, 1)
        CharPosition = $e.CharacterPosition
    }) | Out-Null
}

$synth.add_SpeakProgress($handler)

$text = "Learn patterns, make predictions with a neural network."
$sw = [System.Diagnostics.Stopwatch]::StartNew()
$synth.Speak($text)
$sw.Stop()

$synth.remove_SpeakProgress($handler)

$words | Format-Table -AutoSize
Write-Output "Total Elapsed Playback: $($sw.ElapsedMilliseconds) ms"
Write-Output "Word count: $($words.Count)"

$res = [PSCustomObject]@{
    text = $text
    totalDurationMs = $sw.ElapsedMilliseconds
    words = $words
}

$res | ConvertTo-Json -Depth 4 | Out-File -FilePath "C:\Users\GC\.gemini\antigravity\brain\9db043d4-d094-4a78-9219-d9623839f3d8\phase2_windows_tts_word_boundary_test.json"
