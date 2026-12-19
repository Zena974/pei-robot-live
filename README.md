# PEI Cassure M5 — Agent & Robot Live

Application privée de suivi en direct de l'agent « Chef de cabinet » et du robot `PEI_CassureM5_Auto_v100` sur les comptes MT5 Headway.

## Démarrage local

```bash
npm ci
# Définir TELEMETRY_INGEST_TOKEN dans l'environnement, sans l'écrire dans le dépôt.
npm run build
npm start
```

L'application écoute le port `PORT` (3000 par défaut). Sans `DATABASE_URL`, les relevés sont conservés dans `data/pei-live.json`. En production, la base Postgres managée est utilisée via `DATABASE_URL`.

Le jeton d'ingestion n'est jamais écrit dans le dépôt. Il est fourni par le secret d'application `TELEMETRY_INGEST_TOKEN`.

## Pont MT5

`POST /api/telemetry` exige l'en-tête `Authorization: Bearer <TELEMETRY_INGEST_TOKEN>`.

```json
{
  "accountId": "6736239",
  "balance": 100.00,
  "equity": 99.77,
  "freeMargin": 89.77,
  "connected": true,
  "autoTrading": true,
  "magic": 778100,
  "markets": [],
  "trades": [],
  "voiceMessage": "Message facultatif lu immédiatement si la voix est active."
}
```

`GET /api/accounts` liste les comptes, y compris ceux en attente de connexion MT5, afin que le pont puisse les prendre en charge. Les mots de passe MT5 ne sont ni demandés ni stockés.

## Heure

Tous les horodatages affichés sont convertis en heure de La Réunion (UTC+4).

## Voix et robot

Le petit robot du bandeau « Voix de l'Agent » commente le suivi. Le sélecteur **Français / Créole 974**, placé à côté des commandes vocales, démarre en créole réunionnais. La lecture utilise la voix `fr-FR` du téléphone ou de l'ordinateur.
