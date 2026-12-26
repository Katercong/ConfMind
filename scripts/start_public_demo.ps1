param(
  [Parameter(ValueFromRemainingArguments = $true)]
  [string[]]$ExtraArgs
)
Set-Location (Split-Path -Parent $PSScriptRoot)
uv run --no-sync python -m scripts.public_demo @ExtraArgs
