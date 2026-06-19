# ANTIDOTE EXP BOT

Bot de Discord para:
- Entrar y quedarse en el canal de voz configurado.
- Dar XP por tiempo en voice.
- Crear y dar roles automaticos LvL1, LvL2, LvL3, etc.
- Comandos `/nivel`, `/topvc`, `/sacarbot`, `/meterbot`, `/resetnivel`.
- Canal de logs y canal de top automatico.

## IMPORTANTE
No subas tu token a GitHub. Ponlo en Render como variable de entorno.
Si ya compartiste el token, resetealo en Discord Developer Portal y usa uno nuevo.

## Variables de entorno en Render

Obligatoria:

```txt
TOKEN=tu_token_nuevo
```

CLIENT_ID ya viene configurado:

```txt
CLIENT_ID=1499976204311204001
```

IDs ya configurados:

```txt
GUILD_ID=1345451342566522980
VOICE_CHANNEL_ID=1517376876656464015
LOG_CHANNEL_ID=1517377181607657512
TOP_CHANNEL_ID=1517377385119617074
ADMIN_ROLE_IDS=1383277737925410977,1490302845793341601
BOT_NAME=ANTIDOTE EXP
XP_PER_MINUTE=1
XP_PER_LEVEL=60
```

## Como subir a Render

1. Sube esta carpeta a GitHub.
2. Entra a Render.
3. New + > Web Service.
4. Conecta tu repo de GitHub.
5. Build Command: `npm install`
6. Start Command: `npm start`
7. En Environment agrega `TOKEN`.
8. Deploy.

## Permisos que necesita el bot

- View Channel
- Connect
- Speak
- Manage Roles
- Send Messages
- Use Slash Commands

El rol del bot debe estar por encima de los roles LvL para poder asignarlos.

## Actualizacion niveles 1-100

- El bot crea automaticamente los roles `LvL1` hasta `LvL100` al prender.
- Tambien puedes usar `/crearroles` para verificarlos/crearlos manualmente.
- El nivel maximo es 100.
- El bot entrega automaticamente el rol del nivel actual y quita roles viejos de nivel.

Permiso requerido para crear/dar roles: el bot necesita `Manage Roles` y su rol debe estar por encima de los roles `LvL` en Discord.
