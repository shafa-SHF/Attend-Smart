$url = "https://nodejs.org/dist/v20.11.1/node-v20.11.1-win-x64.zip"
$zip = "node.zip"
$dest = "node-temp"
$final = "node-v20.11.1-win-x64"

if (-not (Test-Path $final)) {
    Write-Output "Downloading Node.js..."
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    Invoke-WebRequest -Uri $url -OutFile $zip
    Write-Output "Extracting Node.js..."
    Expand-Archive -Path $zip -DestinationPath $dest
    Move-Item -Path "$dest\node-v20.11.1-win-x64" -Destination $final
    Remove-Item -Path $zip, $dest -Recurse -Force
    Write-Output "Node.js successfully set up!"
} else {
    Write-Output "Node.js already exists."
}
