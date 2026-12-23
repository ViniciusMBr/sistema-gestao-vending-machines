# Executa, num navegador sem janela (Edge ou Chrome), os testes das regras (prototipo/testes.html) e os
# testes de fluxo nas telas (tools/testes/fluxos.js sobre prototipo/index.html).
# Uso:  powershell -ExecutionPolicy Bypass -File tools\rodar-testes.ps1
# Saida: codigo 0 se todos os testes passaram; 1 caso contrario.
param([string]$Navegador, [string]$Prototipo)

$raiz = Split-Path -Parent $PSScriptRoot
if (-not $Prototipo) { $Prototipo = Join-Path $raiz 'prototipo' }
$Prototipo = (Resolve-Path $Prototipo).Path

if (-not $Navegador) {
    $Navegador = @(
        "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
        "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
        "$env:ProgramFiles\Google\Chrome\Application\chrome.exe"
    ) | Where-Object { Test-Path $_ } | Select-Object -First 1
}
if (-not $Navegador) { Write-Output 'Edge ou Chrome não encontrado. Informe o caminho com -Navegador.'; exit 1 }

function ConvertTo-UrlArquivo([string]$caminho) { ([Uri]$caminho).AbsoluteUri }

$temp = Join-Path ([IO.Path]::GetTempPath()) ('vdm-testes-' + [guid]::NewGuid().ToString('n'))
New-Item -ItemType Directory -Force $temp | Out-Null

# No navegador sem janela as operacoes de criptografia nao terminam a tempo:
# pbkdf2-sync.js faz o mesmo calculo de forma imediata.
$apoio = ConvertTo-UrlArquivo (Join-Path $PSScriptRoot 'testes\pbkdf2-sync.js')
$base = '<head><base href="' + (ConvertTo-UrlArquivo "$Prototipo\") + '"><script src="' + $apoio + '"></script>'

# Carrega a pagina (copia temporaria que aponta para os arquivos do projeto) e le o resultado no DOM.
function Invoke-Pagina([string]$nome, [string]$html) {
    $pagina = Join-Path $temp "$nome.html"
    [IO.File]::WriteAllText($pagina, $html, (New-Object Text.UTF8Encoding $false))
    $dom = Join-Path $temp "$nome.dom"
    $argumentos = @('--headless=new', '--disable-gpu', '--no-first-run', "--user-data-dir=$temp\perfil-$nome",
        '--allow-file-access-from-files', '--window-size=1400,1000', '--virtual-time-budget=600000', '--dump-dom', (ConvertTo-UrlArquivo $pagina))
    Start-Process -FilePath $Navegador -ArgumentList $argumentos -RedirectStandardOutput $dom -RedirectStandardError (Join-Path $temp "$nome.err") -Wait -NoNewWindow
    $saida = [IO.File]::ReadAllText($dom, [Text.Encoding]::UTF8)
    [regex]::Matches($saida, '(?s)<li class="falha">(.*?)</li>') |
        ForEach-Object { Write-Host ('FALHA: ' + [Net.WebUtility]::HtmlDecode(($_.Groups[1].Value -replace '<[^>]+>', ' '))) }
    $resumo = [regex]::Match($saida, 'id="resumo"[^>]*>((\d+) de (\d+)[^<]*)<')
    if (-not $resumo.Success) { Write-Host "${nome}: os testes não terminaram de executar."; return $false }
    Write-Host $resumo.Groups[1].Value
    return $resumo.Groups[2].Value -eq $resumo.Groups[3].Value
}

try {
    $html = [IO.File]::ReadAllText((Join-Path $Prototipo 'testes.html'), [Text.Encoding]::UTF8)
    $regrasOk = Invoke-Pagina 'regras' ($html -replace '<head>', $base)

    $html = [IO.File]::ReadAllText((Join-Path $Prototipo 'index.html'), [Text.Encoding]::UTF8)
    $fluxos = ConvertTo-UrlArquivo (Join-Path $PSScriptRoot 'testes\fluxos.js')
    $html = $html -replace '<head>', ($base + '<script>window.VDM = { CHAVE_STORAGE: "vdm-prototipo-testes" };</script>')
    $fluxosOk = Invoke-Pagina 'fluxos' ($html -replace '</body>', ('<script src="' + $fluxos + '"></script></body>'))

    if ($regrasOk -and $fluxosOk) { exit 0 } else { exit 1 }
}
finally {
    Remove-Item -Recurse -Force $temp -ErrorAction SilentlyContinue
}
