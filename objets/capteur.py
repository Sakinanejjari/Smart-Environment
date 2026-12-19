import os
import json
import random
import time
from datetime import datetime, timezone
from threading import Lock

# Profils des trois salles
SALLES = {
    "A": {
        "nom": "Salle de cours",
        "personnes": 24,
        "machines": 2,
        "exposition": "Sud",
        "temperature": 24,
        "humidite": 53
    },
    "B": {
        "nom": "Salle informatique",
        "personnes": 16,
        "machines": 16,
        "exposition": "Est",
        "temperature": 22,
        "humidite": 49
    },
    "C": {
        "nom": "Bureau",
        "personnes": 4,
        "machines": 1,
        "exposition": "Nord",
        "temperature": 20,
        "humidite": 45
    }
}
def date():
    return datetime.now(timezone.utc).isoformat(
        timespec="milliseconds"
    )
def lire_date(texte):
    if not isinstance(texte, str):
        raise ValueError("Horodatage invalide")
    canonique = texte.replace("Z", "+00:00")
    instant = datetime.fromisoformat(canonique)
    if (
        instant.isoformat(timespec="milliseconds") != canonique
        or not canonique.endswith("+00:00")
    ):
        raise ValueError("Horodatage UTC invalide")

    return instant
def connexion_impossible(client, contexte):
    print("Connexion MQTT impossible. Nouvel essai automatique.",
          flush=True)
def connecter():
    if not os.getenv("OBJ"):
        raise RuntimeError("Variable OBJ absente. Lancer init.py.")
    import paho.mqtt.client as mqtt
    client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
    client.username_pw_set("objet", os.environ["OBJ"])
    client.on_connect_fail = connexion_impossible
    client.on_connect = connexion
    client.on_message = reception
    client.connect_async(os.getenv("BROKER", "broker"), 1883)
    client.loop_start()
    return client
verrou = Lock()
soleil = {
    "Sud": 0.5,
    "Est": 0.3,
    "Nord": 0
}
# État initial des salles
etat = {}
for id_salle in SALLES:
    etat[id_salle] = {
        "co2": 550,
        "reported": "OFF",
        "pic": None,
        "dernier_pic": None,
        "derniere_commande": None
    }
# Connexion au broker MQTT
def connexion(client, contexte, options, code, proprietes):
    if code != 0:
        print("Erreur de connexion :", code)
        return
    print("Connexion réussie")
    client.subscribe("salles/+/commande", qos=1)
# Réception des commandes
def reception(client, contexte, message):
    try:
        donnees = json.loads(message.payload)
        s = donnees["device_id"]
        ordre = donnees["desired"]
        instant = lire_date(donnees["horodatage"])
        if s not in SALLES or message.topic != f"salles/{s}/commande":
            return
        if instant > datetime.now(timezone.utc):
            return
        with verrou:
            salle = etat[s]
            if ordre in ("ON", "OFF"):
                dernier = salle["derniere_commande"]
                if dernier is None or instant > dernier:
                    salle["reported"] = ordre
                    salle["derniere_commande"] = instant
                    print(s, "Ventilation :", ordre)
            elif ordre == "PIC":
                appliquer_pic(
                    salle, donnees, instant, message.retain
                )

    except (KeyError, ValueError, TypeError,
            OverflowError, RecursionError):
        print("Message invalide")
# Simulation d'un pic de CO2
def appliquer_pic(salle, donnees, instant, retenu):
    age = (datetime.now(timezone.utc) - instant).total_seconds()
    valeur = donnees.get("co2_pic", 1650)
    dernier = salle["dernier_pic"]

    if retenu or age > 16:
        return
    if type(valeur) != int:
        return
    if valeur < 1650 or valeur > 5000:
        return
    if dernier is None or instant > dernier:
        salle["pic"] = valeur
        salle["dernier_pic"] = instant
# Simulation des mesures
def mesurer(s):
    profil = SALLES[s]
    salle = etat[s]
    temperature = profil["temperature"] + random.uniform(-1, 1)
    temperature += (
        profil["machines"] * 0.05
        + soleil[profil["exposition"]]
    )

    humidite = profil["humidite"] + random.randint(-2, 2)
    humidite = max(0, min(100, humidite))
    if salle["pic"] is not None:
        salle["co2"] = max(salle["co2"], salle["pic"])
        salle["pic"] = None
    elif salle["reported"] == "ON":
        salle["co2"] = max(420, salle["co2"] - 155)
    else:
        salle["co2"] = min(
            5000, salle["co2"] + profil["personnes"]
        )
    return {
        "device_id": s,
        "horodatage": date(),
        "temperature": round(temperature, 1),
        "humidite": humidite,
        "co2": salle["co2"],
        "reported": salle["reported"]
    }
# Publication des mesures toutes les 5 secondes
def lancer():
    client = connecter()
    while True:
        if client.is_connected():
            for s in SALLES:
                with verrou:
                    mesure = mesurer(s)
                client.publish(
                    f"salles/{s}/telemetry",
                    json.dumps(mesure),
                    qos=1
                )
                print(mesure)
        time.sleep(5)
if __name__ == "__main__":
    lancer()