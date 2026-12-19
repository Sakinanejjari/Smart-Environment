"""Préparation unique des mots de passe locaux (sans secret dans le code)."""
from pathlib import Path
from secrets import token_hex

env = Path(__file__).resolve().parent / ".env"
if not env.exists():
    with env.open("x", encoding="utf-8") as fichier:
        for nom in ("OBJ", "EDGE", "CLOUD", "WEB"):
            fichier.write(f"{nom}={token_hex(16)}\n")
    env.chmod(0o600)
    print("Fichier .env créé.")
else:
    print("Fichier .env existant conservé.")

print("Identifiant Web : etudiant. Mot de passe : valeur WEB dans .env.")
