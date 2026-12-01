@echo off
setlocal
title Projektgalerie 3D
set "starter=%~dp0Projektgalerie-Desktop\Start.ps1"
if not exist "%starter%" (
    echo Bitte das ZIP vollstaendig entpacken und den Starter im entpackten Ordner oeffnen.
    pause
    exit /b 1
)
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -File "%starter%"
if errorlevel 1 (
    echo.
    echo Oeffnen Sie die Startanleitung.pdf oder Galerie im Browser.html im entpackten Ordner.
    pause
    exit /b 1
)
exit /b 0
