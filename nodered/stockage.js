const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

const SALLES = {
    A: { nom: 'Salle de cours', seuil: 1000 },
    B: { nom: 'Salle informatique', seuil: 950 },
    C: { nom: 'Bureau', seuil: 900 }
};
const utc = (t = Date.now()) =>
    new Date(t).toISOString().replace('Z', '+00:00');
function ouvrir(fichier) {
    if (fichier !== ':memory:') {
        fs.mkdirSync(path.dirname(fichier), { recursive: true });
    }
    const db = new DatabaseSync(fichier);

    // Création des tables
    db.exec(`
        PRAGMA journal_mode=WAL;
        PRAGMA busy_timeout=5000;

        CREATE TABLE IF NOT EXISTS config(
            s TEXT PRIMARY KEY,
            seuil INTEGER,
            mode TEXT,
            desired TEXT
        );

        CREATE TABLE IF NOT EXISTS mesures(
            s TEXT,
            ts TEXT,
            temperature REAL,
            humidite REAL,
            co2 INTEGER,
            reported TEXT,
            niveau TEXT,
            PRIMARY KEY(s, ts)
        );

        CREATE TABLE IF NOT EXISTS commandes(
            date TEXT,
            salle TEXT,
            ordre TEXT,
            origine TEXT,
            statut TEXT
        );

        CREATE TABLE IF NOT EXISTS journal(
            ts TEXT,
            s TEXT,
            type TEXT,
            detail TEXT
        );

        CREATE INDEX IF NOT EXISTS commandes_salle
        ON commandes(salle);

        CREATE INDEX IF NOT EXISTS journal_salle
        ON journal(s);

        PRAGMA user_version=1;
    `);

    const get = (sql, ...p) => db.prepare(sql).get(...p);
    const all = (sql, ...p) => db.prepare(sql).all(...p).map(x => ({ ...x }));
    const run = (sql, ...p) => db.prepare(sql).run(...p);
    // Configuration initiale des salles
    for (const [s, p] of Object.entries(SALLES)) {
        run(
            "INSERT OR IGNORE INTO config VALUES (?,?,'AUTO','OFF')",
            s, p.seuil
        );
        run(
            "UPDATE config SET seuil=?,mode='AUTO' WHERE s=?",
            p.seuil, s
        );
    }

    const dernier = s => get(
        'SELECT * FROM mesures WHERE s=? ORDER BY ts DESC LIMIT 1',
        s
    );
    const config = s => get(
        'SELECT * FROM config WHERE s=?',
        s
    );
    const noter = (s, type, detail) => run(
        'INSERT INTO journal VALUES (?,?,?,?)',
        utc(), s, type, detail
    );
    function transaction(fn) {
        db.exec('BEGIN IMMEDIATE');
        try {
            const r = fn();
            db.exec('COMMIT');
            return r;
        } catch (e) {
            db.exec('ROLLBACK');
            throw e;
        }
    }
    // Recherche d'une commande en attente
    function commandeEnAttente(salle) {
        return get(
            "SELECT * FROM commandes WHERE salle=? AND statut='En attente' ORDER BY rowid DESC LIMIT 1",
            salle
        );
    }
    // Création d'une commande de ventilation
    function envoyerConsigne(salle, ordre, maintenant) {
        const date = utc(maintenant);
        run(
            "UPDATE commandes SET statut='Remplacée' WHERE salle=? AND statut='En attente'",
            salle
        );
        run(
            "INSERT INTO commandes VALUES (?,?,?,'AUTO','En attente')",
            date, salle, ordre
        );
        run(
            "UPDATE config SET desired=? WHERE s=?",
            ordre, salle
        );
        noter(salle, 'Commande', 'AUTO · ' + ordre);
        return {
            topic: 'fso/s5/' + salle + '/commande',
            qos: 1,
            retain: true,
            payload: {
                device_id: salle,
                horodatage: date,
                desired: ordre
            }
        };
    }
    // Enregistrement des mesures
    function enregistrer(m, ordre) {
        return transaction(() => {
            const s = m.device_id;
            const avant = dernier(s);

            // Ignorer les doublons
            if (avant && m.horodatage <= avant.ts) {
                return { ignore: true };
            }
            const maintenant = Date.now();
            const age = maintenant - Date.parse(m.horodatage);
            const frais = age >= 0 && age <= 16000;
            run(
                'INSERT INTO mesures VALUES (?,?,?,?,?,?,?)',
                s, m.horodatage, m.temperature,
                m.humidite, m.co2, m.reported, m.niveau
            );

            // Confirmation de la ventilation
            if (frais) {
                const attente = commandeEnAttente(s);
                if (
                    attente &&
                    attente.ordre === m.reported &&
                    attente.date < m.horodatage
                ) {
                    run(
                        "UPDATE commandes SET statut='Confirmée' WHERE salle=? AND date=? AND ordre=? AND statut='En attente'",
                        s, attente.date, attente.ordre
                    );

                    noter(
                        s, 'Confirmation',
                        'Ventilation ' + m.reported
                    );
                }
            }

            // Gestion des alertes
            let alerte = null;
            const ancienNiveau = avant ? avant.niveau : 'normal';

            if (ancienNiveau !== m.niveau) {
                alerte = s + ' · ' + m.niveau + ' · ' + m.co2 + ' ppm';

                noter(
                    s,
                    m.niveau === 'normal' ? 'Retour' : 'Alerte',
                    alerte
                );
            }
            if (!avant || avant.reported !== m.reported) {
                noter(s, 'État', 'Ventilation ' + m.reported);
            }
            let commande = null;
            if (frais) {
                const attente = commandeEnAttente(s);
                const consigneChange = ordre !== config(s).desired;
                const attenteExpiree =
                    !attente ||
                    attente.ordre !== ordre ||
                    maintenant - Date.parse(attente.date) >= 15000;
                const etatIncorrect = m.reported !== ordre;
                if (consigneChange || (etatIncorrect && attenteExpiree)) {
                    commande = envoyerConsigne(s, ordre, maintenant);
                }
            }
            return { commande, alerte };
        });
    }
    // Simulation d'un pic de CO2
    function pic(s) {
        if (!Object.hasOwn(SALLES, s)) {
            throw Error('Salle inconnue');
        }

        return transaction(() => {
            const m = dernier(s);
            const maintenant = Date.now();

            if (!m || maintenant - Date.parse(m.ts) > 16000) {
                throw Error('Capteur indisponible');
            }

            const dernierPic = get(
                "SELECT date FROM commandes WHERE salle=? AND ordre='PIC' ORDER BY rowid DESC LIMIT 1",
                s
            );

            if (
                dernierPic &&
                maintenant - Date.parse(dernierPic.date) < 5000
            ) {
                throw Error('Patienter 5 secondes');
            }
            const date = utc(maintenant);
            run(
                "INSERT INTO commandes VALUES (?,?,'PIC','SIMULATION','Demandée')",
                date, s
            );
            noter(s, 'Simulation', 'Pic de CO₂ demandé');
            return {
                topic: 'fso/s5/' + s + '/commande',
                qos: 1,
                retain: false,
                payload: {
                    device_id: s,
                    horodatage: date,
                    desired: 'PIC',
                    co2_pic: 1650
                }
            };
        });
    }
    // Données affichées dans le Dashboard
    function vue(s) {
        return {
            mesure: dernier(s),
            config: config(s),
            historique: all(
                'SELECT ts,temperature,humidite,co2 FROM mesures WHERE s=? ORDER BY ts DESC LIMIT 720',
                s
            ).reverse(),
            journal: all(
                'SELECT ts AS Date,s AS Salle,type AS Type,detail AS Détail FROM journal WHERE s=? ORDER BY rowid DESC LIMIT 100',
                s
            ),
            commandes: all(
                'SELECT date AS Date,salle AS Salle,ordre AS Ordre,origine AS Origine,statut AS Statut FROM commandes WHERE salle=? ORDER BY rowid DESC LIMIT 100',
                s
            )
        };
    }
    return {
        config,
        dernier,
        enregistrer,
        pic,
        vue,
        noter,
        fermer: () => db.close()
    };
}
module.exports = { ouvrir, SALLES, utc };
