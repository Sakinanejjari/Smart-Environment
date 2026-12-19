const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const role = process.env.ROLE;
const secret = process.env.MQTT_PASSWORD;
const web = process.env.WEB;
if (!['edge', 'cloud'].includes(role) || !secret || !web) {
    throw Error('Configuration absente : vérifier .env et ROLE');
}
const cloud = role === 'cloud';
const dir = process.env.NR_WORKDIR || '/tmp/nodered-s5';

fs.mkdirSync(dir, {
    recursive: true,
    mode: 0o700
});
// Chargement des modules Node-RED
const modules = path.join(dir, 'node_modules');

if (!fs.existsSync(modules)) {
    fs.symlinkSync(
        path.join(__dirname, 'node_modules'),
        modules,
        'dir'
    );
}
fs.copyFileSync(
    path.join(__dirname, 'package.json'),
    path.join(dir, 'package.json')
);
// Chargement du flow Edge ou Cloud
const flow = path.join(dir, 'flows.json');
fs.copyFileSync(
    path.join(__dirname, role + '.json'),
    flow
);
// Identifiants MQTT
const idBroker = cloud ? 'cloudbroker' : 'broker1';
const credentials = {
    [idBroker]: {
        user: role,
        password: secret
    }
};
fs.writeFileSync(
    path.join(dir, 'flows_cred.json'),
    JSON.stringify(credentials),
    { mode: 0o600 }
);
// Authentification de l'utilisateur
const attendu = Buffer.from(
    'Basic ' + Buffer.from('etudiant:' + web).toString('base64')
);
function authentifier(req, res, next) {
    const recu = Buffer.from(
        req.headers.authorization || ''
    );

    if (
        recu.length === attendu.length &&
        crypto.timingSafeEqual(recu, attendu)
    ) {
        return next();
    }

    res.setHeader(
        'WWW-Authenticate',
        'Basic realm="Smart Environment S5"'
    );

    res.status(401).send('Accès refusé');
}
module.exports = {
    flowFile: flow,
    uiPort: 1880,
    httpAdminRoot: '/red',
    httpAdminMiddleware: authentifier,
    httpNodeRoot: '/',
    httpNodeAuth: {
        user: 'etudiant',
        pass: require('bcryptjs').hashSync(web, 10)
    },
    credentialSecret: false,
    mqttReconnectTime: 2000
};
// Connexion SQLite uniquement pour la plateforme Cloud
if (cloud) {
    const stockage = require('./stockage').ouvrir(
        process.env.DB || '/historique/salles.db'
    );

    module.exports.functionGlobalContext = { stockage };
}