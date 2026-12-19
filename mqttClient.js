'use strict';

let _client = null;
let _ready  = false;

function connect() {
    const url = process.env.MQTT_BROKER_URL;
    if (!url) {
        log('WARN', 'MQTT_BROKER_URL não definido — publicação MQTT desativada');
        return;
    }

    let mqtt;
    try { mqtt = require('mqtt'); } catch (_) {
        log('ERROR', 'Pacote "mqtt" não instalado — execute npm install');
        return;
    }
    const opts = { reconnectPeriod: 5000, keepalive: 60 };
    if (process.env.MQTT_USERNAME) opts.username = process.env.MQTT_USERNAME;
    if (process.env.MQTT_PASSWORD) opts.password = process.env.MQTT_PASSWORD;

    _client = mqtt.connect(url, opts);
    _client.on('connect',   () => { _ready = true;  log('INFO',  `Conectado: ${url}`); });
    _client.on('reconnect', () => { _ready = false; log('WARN',  'Reconectando…'); });
    _client.on('close',     () => { _ready = false; });
    _client.on('error', err =>      log('ERROR', `Erro: ${err.message}`));
}

function publish(topic, payload) {
    if (!_client || !_ready) return;
    const msg = typeof payload === 'string' ? payload : JSON.stringify(payload);
    _client.publish(topic, msg, { retain: true, qos: 1 }, err => {
        if (err) log('ERROR', `Publish falhou (${topic}): ${err.message}`);
    });
}

function log(level, msg) {
    const ts = new Date().toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, '');
    const fn = level === 'ERROR' ? console.error : level === 'WARN' ? console.warn : console.log;
    fn(`${ts} ${level.padEnd(5)} [MQTT] ${msg}`);
}

module.exports = { connect, publish };
