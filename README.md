# Almacén · Retiro de Inventario

Consola para tablet que registra retiros de inventario directamente en Odoo. Sustituye
la captura manual de movimientos: el operador busca el producto, elige el lote, firma
en pantalla, y la app escribe el movimiento en Odoo vía JSON-RPC.

## Capturas

| Acceso | Selección de modo |
|---|---|
| ![Pantalla de acceso con PIN](docs/login.png) | ![Selección de modo de trabajo](docs/modos.png) |

## Qué hace

- **Retiro de Componentes** y **Salida de Producto Terminado**: lista las transferencias
  pendientes del picking type correspondiente y permite confirmarlas.
- Búsqueda de productos y consulta de existencias por lote.
- Firma en pantalla y reporte PDF de los movimientos del día.
- Login con PIN de 4 dígitos (scrypt + sal) y bloqueo temporal tras 5 intentos.

## Stack

- **Frontend**: React 19 · Vite · Tailwind CSS 4 · TypeScript
- **Backend**: Express 4 · tsx · cliente JSON-RPC propio contra Odoo
- Sin base de datos propia: Odoo es la única fuente de verdad.

## Requisitos

- Node.js 20 o superior
- Una instancia de Odoo con el módulo de Inventario y una API key

## Instalación

```bash
npm install
cd server && npm install && cd ..
```

### 1. Configurar Odoo

```bash
cp server/.env.example server/.env
```

Edita `server/.env` con los datos de tu instancia. La API key se genera en Odoo en
*Preferencias de usuario → Seguridad de la cuenta → Nueva clave de API*.

Para los dos `ODOO_PICKING_TYPE_*`: *Inventario → Configuración → Tipos de operación*,
abre el tipo que necesites y toma el `id` de la URL.

### 2. Generar los PIN

```bash
node server/scripts/gen-pins.mjs 1234 9999
```

El primero es el PIN de acceso; el segundo, el PIN maestro, que permite restablecer el
primero desde la propia app. Se guardan hasheados en `server/data/pins.json`, que no se
versiona. El formato está en `server/data/pins.example.json`.

### 3. Arrancar

En dos terminales:

```bash
cd server && npm run dev   # backend en :3001
npm run dev                # frontend en :5173
```

Para uso real en una red local, `preview` sirve la versión compilada y responde mucho
mejor por Wi-Fi:

```bash
npm run build
npm run preview
```

El frontend deduce la URL del backend a partir del host de la página, así que una tablet
funciona sin configurar IPs.

## Personalización

Variables opcionales en un `.env.local` en la raíz:

| Variable | Efecto |
|---|---|
| `VITE_ORG_NAME` | Nombre de la organización en el login y el encabezado del PDF |
| `VITE_ORG_LOGO` | Ruta al logo, p. ej. `/mi-logo.webp` dentro de `public/` |
| `VITE_API_URL` | URL del backend, si no se puede deducir del host |

Sin ellas la app funciona con textos e iconos genéricos.

## Notas

- `server/.env`, `server/data/*.json` y `.env.local` nunca se versionan.
- En `scripts/` hay un vigilante para Windows que levanta backend y frontend al iniciar
  sesión y los reinicia si se caen.
