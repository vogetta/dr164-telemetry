# DR164 Telemetry — WEG drive monitoring over low-cost Modbus gateways

Open-source industrial telemetry for **WEG CFW500 variable-frequency drives** and **WEG SSW07 soft-starters**, connected through inexpensive **USR-DR164** RS-485 → TCP gateways.

It is a single Node.js service that:

- accepts TCP connections from any number of DR164 gateways sitting behind NAT (the gateway dials out, no port forwarding at the plant);
- identifies each gateway by its registration packet (serial number) and polls the drives on its RS-485 bus over Modbus;
- validates every reading against physical limits to drop corrupted frames;
- stores telemetry in **PostgreSQL** and optionally republishes it to an **MQTT** broker;
- serves a multi-tenant **web dashboard** (React + Ant Design) with per-company users, run-hour meters, energy (kWh) and cost, fault history with WEG fault-code descriptions, Telegram fault alerts, and weekly/monthly PDF + Excel reports by e-mail.

It has been running in production at industrial sites in southern Brazil (chemical dosing skids, pumps, agitators, compressors).

> The UI and in-code comments are in **Brazilian Portuguese**. Contributions with translations are welcome.

## Why

WEG drives are everywhere in Brazilian and Latin American factories, but small and mid-sized plants rarely have a SCADA or an IIoT platform. Commercial solutions are expensive and usually tied to specific hardware. This project shows that a low-cost DR164 gateway plus a small VPS is enough for reliable remote monitoring of a whole drive fleet, with register maps that already handle the quirks of real WEG firmware.

## Architecture

```
Plant (behind NAT)                       VPS / cloud
──────────────────────                   ──────────────────────────────────────
[CFW500] [SSW07] ...                     [this service]
     │ RS-485 Modbus RTU                    ├─ TCP :5020  ← gateways connect here
     ▼                                      │    registration packet = gateway SN
[USR-DR164]  ── TCP client ──────────►      │    sequential polling per gateway
 Protocol Conversion mode                   ├─ HTTP :3001  dashboard + REST API
                                            ├─ PostgreSQL  telemetry, daily stats, users
                                            └─ MQTT (optional) {base}/{sn}/{device}/status
```

## Quick start

Requirements: Node.js ≥ 20 and PostgreSQL. The tables are created automatically on first start.

```bash
cp .env.example .env        # set DATABASE_URL and TOKEN_SECRET at minimum
npm install
npm run build               # builds the React dashboard into frontend/dist
node create-admin.js 'a-strong-password' admin@yourcompany.com
npm start
```

Open `http://localhost:3001`. With `DEMO_ENABLED=true` a demo company with 6 simulated WEG drives is created, so you can explore the dashboard and reports without hardware.

### Docker

```bash
docker build -t dr164-telemetry .
docker run --env-file .env -p 5020:5020 -p 3001:3001 dr164-telemetry
```

Expose `5020/tcp` for the gateways and `3001/tcp` (behind a reverse proxy with HTTPS) for the dashboard.

## Configuring the USR-DR164

| Section | Field | Value |
|---|---|---|
| Serial | Baud / parity / data / stop | Same as the drives |
| Serial | ModBUS | **Protocol Conversion** |
| Socket A | Protocol | **TCP-Client** |
| Socket A | Server address / port | Your server and `TCP_PORT` (default `5020`) |
| Socket A | Reg set / mode | **User** / **FIRST** |
| Socket A | Reg packet | A unique serial per gateway |

New gateways show up as pending in the **Gateways** page, where you assign the company and the drives (slave ID + type).

## Supported devices

| Device | Data read |
|---|---|
| WEG CFW500 | Output and setpoint frequency, motor current, DC link voltage, torque, power, heatsink temperature, status word, alarm/fault codes and the last 3 faults with their conditions |
| WEG SSW07 | Motor current and phase currents (R/S/T), apparent power, temperature, status, current and last errors |

Register maps live in `registerMap.js`. Blocks are kept at ≤ 2 registers per read, because some WEG firmware truncates larger reads. Adding another drive family means adding a map there.

## Main configuration

All options are documented in `.env.example`. The most important ones:

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string |
| `TOKEN_SECRET` | Secret used to sign login tokens. **Set a long random value in production** |
| `TCP_PORT` / `HTTP_PORT` | Gateway port / dashboard port |
| `POLL_INTERVAL_MS`, `INTER_SLAVE_MS`, `SLOW_POLL_EVERY` | Polling timing (saves CPU and cellular data) |
| `MQTT_BROKER_URL`, `MQTT_BASE_TOPIC` | Optional MQTT republishing |
| `TELEGRAM_BOT_TOKEN` | Optional fault alerts |
| `SMTP_*`, `WEEKLY_REPORT_*`, `MONTHLY_REPORT_*` | User invitations and scheduled reports |

## Security notes

- Always set `TOKEN_SECRET`. Without it the service generates a temporary random secret, and every login expires on restart.
- Put the dashboard behind HTTPS. The per-user IP allow-list reads `X-Forwarded-For`, so only use it behind a reverse proxy that overwrites that header.
- Gateways are identified by their registration packet only. Treat the serial as a shared secret and firewall port `5020` if you can.

## Contributing

Issues and pull requests are welcome, especially register maps for other WEG drives (CFW11, CFW700, SSW900), other gateway models and English translations of the UI.

## License

MIT. See [LICENSE](LICENSE).

Built and maintained by [EletroVOG](https://www.eletrovog.com.br), industrial automation, Itajaí/SC, Brazil.
