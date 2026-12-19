@echo off
setlocal
cd /d "%~dp0"
echo Smart Environment - lancement local
echo.
docker info >nul 2>&1
if errorlevel 1 (
    echo Docker Desktop doit etre ouvert et pret.
    echo Demarrez Docker Desktop, attendez, puis relancez ce fichier.
    pause
    exit /b 1
)
if exist ".env" goto config
py -3 --version >nul 2>&1
if errorlevel 1 goto python
py -3 init.py
if errorlevel 1 goto erreur
goto config
:python
python --version >nul 2>&1
if errorlevel 1 (
    echo Python 3 est necessaire pour generer les secrets.
    pause
    exit /b 1
)
python init.py
if errorlevel 1 goto erreur
:config
docker compose config --quiet
if errorlevel 1 goto erreur
echo.
echo Attendez le demarrage des services avant d'ouvrir le navigateur.
echo Cloud : http://localhost:1880/red/
echo Edge : http://localhost:1881/red/
echo Dashboard : http://localhost:1880/dashboard/salles
echo Identifiant : etudiant. Mot de passe : WEB dans .env
echo Laissez cette fenetre ouverte pendant la demonstration.
echo.
docker compose up --build
if errorlevel 1 goto erreur
pause
exit /b 0
:erreur
echo Une erreur est survenue. Consultez le message ci-dessus.
pause
exit /b 1
