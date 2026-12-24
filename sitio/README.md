# Sitio de JOSEL con usuario y contraseña

Sirve la página de `web/` al equipo sin que nadie necesite una cuenta de Claude. Las consultas se pagan con la clave de la API de la empresa.

## Ponerlo en línea

1. **Clave de Claude.** Entra a <https://platform.claude.com>, agrega saldo en facturación, fija un límite de gasto mensual y crea una clave de API. Cópiala: solo se muestra una vez.
2. **Alojamiento.** Crea una cuenta en <https://render.com> y agrega una forma de pago.
3. Abre <https://render.com/deploy?repo=https://github.com/jose-luis-aispuro/JOSEL_IA>. Render lee `render.yaml` y pide dos datos:
   - `ANTHROPIC_API_KEY`: la clave del paso 1.
   - `ADMIN_CLAVE`: la contraseña del administrador, de 10 caracteres o más.
4. Confirma y espera a que el servicio aparezca activo. Render muestra la dirección del sitio.
5. Entra con el usuario `admin` y tu contraseña. En **Administrar**: sube `precios.json`, ajusta el tope mensual y agrega a cada persona.

La clave y la contraseña se escriben solo en Render. No las pongas en este repositorio, que es público, ni en un chat.

## Uso diario

- **Persona que olvidó su contraseña:** Administrar, "Contraseña nueva".
- **Administrador que olvidó la suya:** cambia `ADMIN_CLAVE` en Render; al reiniciar, esa es la nueva contraseña de `admin`.
- **Alguien que deja el equipo:** Administrar, "Quitar acceso". Sale en ese momento.
- **Correcciones:** el administrador las aprueba en Aprendizajes y JOSEL las usa de inmediato.

## Límites

- Tope mensual general (US$50 al inicio) y, si se quiere, uno por persona. Se revisan antes de cada consulta, así que la última puede rebasarlos por unos centavos.
- El gasto mostrado es una estimación con los precios de `chat.js`. El cobro exacto está en la consola de Claude.
- Los datos están en un solo disco: el sitio corre en un solo servidor y se interrumpe unos segundos al actualizarse.
- El modelo Opus 5.6 requiere que Anthropic conserve las consultas 30 días. Eviten escribir datos personales de clientes.

## Desarrollo

Requiere Node 22.

```bash
npm ci
npm test
ADMIN_CLAVE=una-clave-local npm start
```

Para probar el chat en tu equipo hace falta acceso a la API: `ANTHROPIC_API_KEY`.

| Archivo | Contenido |
|---|---|
| `servidor.js` | Páginas, acceso, historial, correcciones y administración |
| `chat.js` | Llamadas a Claude, herramientas y costo |
| `datos.js` | Base de datos SQLite, contraseñas y sesiones |
| `publico/` | Entrada, cambio de contraseña, administración y `sitio.js`, que conecta la página con el servidor |
| `prueba.js` | Pruebas con un Claude simulado |
