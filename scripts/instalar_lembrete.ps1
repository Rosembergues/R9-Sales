# Instala um lembrete diário (popup) em qualquer computador.
# Padrão: "Hora de atualizar a base dos coordenadores", todo dia às 12h.
# Não precisa do projeto nem de administrador: o lembrete fica na conta de quem roda.
#
# Uso (botão direito no arquivo → "Executar com o PowerShell"), ou no PowerShell:
#   powershell -ExecutionPolicy Bypass -File .\instalar_lembrete.ps1
#   powershell -ExecutionPolicy Bypass -File .\instalar_lembrete.ps1 -Remover
# Opcional: -Hora 09:30  -Dias Seg,Ter,Qua,Qui,Sex  -Mensagem "..."  -Pasta "C:\..." (mostra e abre a pasta)
param(
    [string]$Mensagem = 'Hora de atualizar a base dos coordenadores',
    # Horário do aviso (hh:mm).
    [string]$Hora = '12:00',
    # Dias da semana; "Todos" = todo dia. Ex.: Seg,Ter,Qua,Qui,Sex
    [string[]]$Dias = @('Todos'),
    # Pasta opcional: aparece no aviso, com a opção de abri-la.
    [string]$Pasta = '',
    # Nome da tarefa no Agendador (troque para ter mais de um lembrete no mesmo computador).
    [string]$Nome = 'R9Hub Lembrete Coordenadores',
    [switch]$Remover
)

$ErrorActionPreference = 'Stop'
$destino = Join-Path $env:LOCALAPPDATA 'R9Hub'
$script = Join-Path $destino (($Nome -replace '[^\w-]', '_') + '.ps1')

if ($Remover) {
    Unregister-ScheduledTask -TaskName $Nome -Confirm:$false -ErrorAction SilentlyContinue
    Remove-Item $script -Force -ErrorAction SilentlyContinue
    Write-Host "Lembrete '$Nome' removido."
    return
}

if ($Hora -notmatch '^([01]?\d|2[0-3]):[0-5]\d$') { throw "Hora inválida: '$Hora' (use hh:mm, ex.: 12:00)." }
New-Item -ItemType Directory -Force $destino | Out-Null

# O aviso em si. Aspas simples dobradas = aspas dentro do texto.
$msg = $Mensagem.Replace("'", "''")
if ($Pasta) {
    New-Item -ItemType Directory -Force $Pasta | Out-Null
    $p = $Pasta.Replace("'", "''")
    $corpo = @"
Add-Type -AssemblyName System.Windows.Forms
`$nl = [Environment]::NewLine
`$r = [System.Windows.Forms.MessageBox]::Show('$msg' + `$nl + `$nl + '$p' + `$nl + `$nl + 'Abrir a pasta agora?',
    'R9 Hub - Lembrete', [System.Windows.Forms.MessageBoxButtons]::YesNo, [System.Windows.Forms.MessageBoxIcon]::Information)
if (`$r -eq [System.Windows.Forms.DialogResult]::Yes) { Start-Process explorer.exe '$p' }
"@
} else {
    $corpo = @"
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.MessageBox]::Show('$msg', 'R9 Hub - Lembrete',
    [System.Windows.Forms.MessageBoxButtons]::OK, [System.Windows.Forms.MessageBoxIcon]::Information) | Out-Null
"@
}
$corpo | Set-Content -Path $script -Encoding UTF8

$mapa = @{ Seg = 'Monday'; Ter = 'Tuesday'; Qua = 'Wednesday'; Qui = 'Thursday'; Sex = 'Friday'; Sab = 'Saturday'; Dom = 'Sunday' }
$quando = [datetime]::ParseExact($Hora, 'H:mm', $null)
$listaDias = $Dias -split ',' | ForEach-Object { $_.Trim() } | Where-Object { $_ }
if ($listaDias -contains 'Todos') {
    $gatilho = New-ScheduledTaskTrigger -Daily -At $quando
} else {
    $semana = $listaDias | ForEach-Object {
        if (-not $mapa.ContainsKey($_)) { throw "Dia inválido: '$_' (use Seg, Ter, Qua, Qui, Sex, Sab, Dom ou Todos)." }
        $mapa[$_]
    }
    $gatilho = New-ScheduledTaskTrigger -Weekly -DaysOfWeek $semana -At $quando
}

$acao = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$script`""
# Se o computador estava desligado no horário, avisa assim que ligar.
$config = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName $Nome -Action $acao -Trigger $gatilho -Settings $config `
    -Description "Popup: $Mensagem" -Force | Out-Null

Write-Host "Lembrete '$Nome' instalado: $Hora ($($listaDias -join ', '))."
Write-Host "Para testar agora:  Start-ScheduledTask -TaskName '$Nome'"
Write-Host "Para remover:       powershell -ExecutionPolicy Bypass -File .\instalar_lembrete.ps1 -Remover"
