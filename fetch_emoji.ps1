$ErrorActionPreference = 'Continue'
Set-Location 'C:\Users\24566\Doubao\chats\2026-12-14\new-chat\毕业设计产物\platform-online'
New-Item -ItemType Directory -Force -Path public\emoji | Out-Null
$pairs = @(
  @('cat-face', 'Cat face/Flat/cat_face_flat.svg'),
  @('dog-face', 'Dog face/Flat/dog_face_flat.svg'),
  @('rabbit-face', 'Rabbit face/Flat/rabbit_face_flat.svg'),
  @('bear-face', 'Bear face/Flat/bear_face_flat.svg'),
  @('paw-prints', 'Paw prints/Flat/paw_prints_flat.svg'),
  @('red-heart', 'Red heart/Flat/red_heart_flat.svg'),
  @('sparkles', 'Sparkles/Flat/sparkles_flat.svg'),
  @('cat', 'Cat/Flat/cat_flat.svg'),
  @('dog', 'Dog/Flat/dog_flat.svg'),
  @('house-with-garden', 'House with garden/Flat/house_with_garden_flat.svg'),
  @('lock', 'Lock/Flat/lock_flat.svg'),
  @('bone', 'Bone/Flat/bone_flat.svg')
)
foreach ($p in $pairs) {
  $n = $p[0]; $ok = $false
  try { Invoke-WebRequest -Uri ("https://api.iconify.design/fluent-emoji-flat/" + $n + ".svg") -OutFile ("public\emoji\" + $n + ".svg") -UseBasicParsing -TimeoutSec 25; $ok = $true } catch {}
  if (-not $ok) {
    $rel = $p[1] -replace ' ', '%20'
    try { Invoke-WebRequest -Uri ("https://gh-proxy.com/https://raw.githubusercontent.com/microsoft/fluentui-emoji/main/assets/" + $rel) -OutFile ("public\emoji\" + $n + ".svg") -UseBasicParsing -TimeoutSec 30; $ok = $true } catch {}
  }
  Write-Output ("$n ok=$ok")
}
Get-ChildItem public\emoji | Select-Object Name, Length | Format-Table | Out-String | Write-Output