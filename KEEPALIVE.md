# Keepalive del backend (desactivado)

Desde el **2026-12-03** el keepalive automático está desactivado a propósito.

## Por qué

El workflow pingueaba `/api/health` cada 5 minutos. Ese endpoint hacía `SELECT 1`,
lo que despertaba Neon y reiniciaba su auto-suspend de 5 minutos. Resultado: el
compute quedaba encendido 24/7 y agotaba las **100 CU-horas** del plan Free de Neon.

## Cómo está ahora

- La tienda pública es **estática**: no llama a la API para mostrar productos.
- El checkout intenta guardar el pedido, pero si la API no responde **sigue por WhatsApp**.
- `/api/health` **no toca la base**. El chequeo real es `/api/health/db`, solo para uso manual.
- Render puede dormirse. La primera visita al panel `/admin` puede tardar 30-50 s.
- Neon se suspende solo a los 5 minutos de inactividad.

## Si querés despertar la API a mano

- GitHub → **Actions** → **Despertar API (manual)** → **Run workflow**.
- O abrir <https://carvex-api.onrender.com/api/health> en el navegador.

## No volver a activar el cron

Si algún día hace falta mantener Render caliente, apuntá el ping a `/api/health`
(nunca a `/api/health/db`) y tené en cuenta el límite de ~750 h/mes de Render Free.
