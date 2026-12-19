# Smart Environment — IoT S5

Projet de surveillance de trois salles avec Python, MQTT, Node-RED et SQLite.
La ventilation est commandée automatiquement en fonction des mesures.

## 1. Démarrage

Prérequis : Docker Desktop (Compose v2), Python 3, navigateur et Internet
pour télécharger les images et dépendances au premier lancement.

Ouvrir Docker Desktop, extraire le ZIP et entrer dans le dossier
`Smart_Environment`. Sous Windows, double-cliquer sur `demarrer.cmd`.
Ou exécuter :

```bash
python init.py
docker compose up --build
```

`init.py` crée les secrets dans `.env` une seule fois. Ensuite,
`docker compose up` suffit. Ne pas partager le fichier `.env`.

| Interface | Adresse |
|---|---|
| Dashboard | http://localhost:1880/dashboard/salles |
| Node-RED Cloud | http://localhost:1880/red/ |
| Node-RED Edge | http://localhost:1881/red/ |

Utilisateur : **etudiant**. Mot de passe : valeur **WEB** dans `.env`.
Pour arrêter : `docker compose down`. Ne pas ajouter `-v` (efface les données).

## 2. Code à comprendre

![Architecture IoT](architecture.svg)

| Fichier | Rôle |
|---|---|
| `objets/capteur.py` | Profils, simulation des mesures et actionneur |
| `nodered/edge.json` | Filtrage, arrondi, relais des messages MQTT |
| `nodered/cloud.json` | Règles, alertes, Dashboard et commandes |
| `nodered/stockage.js` | Stockage SQLite, confirmation et journal |
| `nodered/settings.js` | Configuration commune des instances Edge/Cloud |
| `docker-compose.yml` | Démarrage des cinq services |

Edge et Cloud utilisent **la même image Node-RED**, mais sont deux conteneurs
distincts qui chargent leur propre flow. Le Dashboard est directement dans
le nœud ui-template de `cloud.json`. Pour conserver une modification dans l'éditeur,
exporter le flow complet (sans credentials) dans `edge.json` ou `cloud.json`
et reconstruire avec `docker compose up --build`.

Les autres fichiers sont des configurations techniques.
Le rapport PDF contient les captures d'écran de la version précédente.

## 3. Architecture et messages

Mesures MQTT : `salles/A/telemetry` → Edge → `fso/s5/A/telemetry` → Cloud.
Commandes : `fso/s5/A/commande` → Edge → `salles/A/commande` → objet.
A est remplacé par B ou C. QoS 1, commandes ON/OFF retenues ; PIC non retenu.

Exemple de mesure :

```json
{"device_id":"A","horodatage":"2026-12-16T10:00:00.000+00:00","temperature":24.6,"humidite":53,"co2":1650,"reported":"OFF"}
```

Exemple de commande :

```json
{"device_id":"A","horodatage":"2026-12-16T10:00:01.000+00:00","desired":"ON"}
```

`desired` est la consigne ; `reported` est l'état réellement renvoyé.
Les commandes sont confirmées par une mesure récente et postérieure.

## 4. Régulation

| Salle | Occupants | Machines | Exposition | Température / humidité | CO₂ attention / critique |
|---|---:|---:|---|---|---|
| A | 24 | 2 | Sud | 24 °C / 53 % | 1000 / 1400 ppm |
| B | 16 | 16 | Est | 22 °C / 49 % | 950 / 1350 ppm |
| C | 4 | 1 | Nord | 20 °C / 45 % | 900 / 1300 ppm |

Toutes les 5 s : température, humidité, CO₂ simulé. Le CO₂ augmente
avec l'occupation (ventilation OFF) et baisse de 155 ppm par cycle (ON).

- Attention : dépassement du seuil CO₂, température ≥ 28 °C ou humidité ≥ 70 %.
- Critique : CO₂ ≥ seuil + 400 ppm, température ≥ 35 °C ou humidité ≥ 80 %.
- Sinon : normal.
- Ventilation ON dès attention/critique. OFF au retour à CO₂ ≤ seuil − 150 ppm,
  température ≤ 26 °C et humidité ≤ 65 % (hystérésis).

Seuils pédagogiques pour la simulation. Les messages invalides et doublons
sont ignorés, une mesure de plus de 16 s ne provoque pas de commande.

## 5. Démonstration

1. Ouvrir le Dashboard ; attendre les mesures des salles A, B et C.
2. Sur A, cliquer « Simuler un pic critique ».
3. Observer 1650 ppm, alerte critique, consigne ON et confirmation réelle ON.
4. Attendre le retour à la normale, la consigne OFF et sa confirmation.
5. Consulter l'historique, choisir une autre salle et lire le journal.
6. Arrêter avec `docker compose down`, relancer et vérifier l'historique.

## 6. Sécurité et stockage

Mosquitto : comptes et ACL (objet, edge, cloud), accès anonyme interdit.
Nginx : authentification HTTP Basic et accès local uniquement (127.0.0.1).
Les mots de passe sont générés dans `.env` ; aucun secret dans les flows.
HTTP et MQTT ne sont pas chiffrés : déploiement local uniquement.
SQLite utilise des transactions et requêtes paramétrées. Le volume
`historique` conserve mesures, états, commandes et événements après redémarrage.
Le volume `messages` conserve les données du broker.

## 7. Vérifications demandées par le professeur

Effectuer les contrôles directement dans Docker, Node-RED et le Dashboard.
Aucun script de test supplémentaire n'est requis.

| Vérification | Résultat attendu |
|---|---|
| Démarrage de Docker Compose | Les cinq services restent en fonctionnement. |
| Communication IoT et traitement Edge | Le Dashboard reçoit les mesures JSON des salles A, B et C. |
| Dégradation et régulation | Un pic simulé provoque une alerte critique, ON réel, puis retour normal et OFF confirmé. |
| Persistance | Les anciennes mesures et commandes restent disponibles après redémarrage. |
| Authentification | Les accès Web et MQTT anonymes sont refusés. |
| Gestion d'erreur | Un message JSON invalide est rejeté sans arrêt des services. |

**1. Démarrage :** dans un second terminal, exécuter `docker compose ps`.
**2. Démonstration :** suivre les étapes de la section 5 dans le Dashboard.
**3. Persistance :** arrêter avec `docker compose down`, relancer avec
`docker compose up`, puis retrouver une mesure et une commande antérieures.
**4. Sécurité :** ouvrir le Dashboard en fenêtre privée sans identifiants,
puis tester le broker sans identifiants :

```bash
docker compose exec broker mosquitto_sub -h localhost -t "salles/#" -W 3
```

Le broker doit refuser la connexion.

**5. Gestion d'erreur :** envoyer un message non JSON avec le compte autorisé,
puis consulter les logs de la passerelle :

```bash
docker compose exec broker sh -c 'mosquitto_pub -h localhost -u objet -P "$OBJ" -t salles/A/telemetry -m invalide -q 1'
docker compose logs --tail=20 passerelle
```

La mesure doit être rejetée et le Dashboard doit continuer à recevoir les
mesures valides.

Le code métier a été vérifié hors réseau lors du développement, notamment
les scénarios des trois salles et la persistance SQLite. Les cinq fichiers de
tests automatisés ne sont pas inclus dans cette version. Les contrôles réels
sous Docker, Mosquitto et Nginx restent à exécuter sur le poste de remise.

En cas de blocage : `docker compose ps -a` et `docker compose logs --tail=80`.
Vérifier aussi que Docker Desktop est prêt et que 1880/1881 sont libres.

## 8. Livrables

Code source complet, Docker Compose, configurations, README, schéma
d'architecture et rapport de 12 pages. Les vérifications sont décrites dans
ce README et dans le rapport. Toutes les fonctionnalités obligatoires du
sujet Smart Environment sont conservées.
