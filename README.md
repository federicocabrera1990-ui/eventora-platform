# fefo_dj_

fefo_dj_ reúne los recuerdos de un evento: el anfitrión crea un evento, comparte un QR descargable, recibe mensajes y fotos, y los muestra en una pantalla en vivo. La interfaz está en español y funciona como una SPA con React, TypeScript y Vite.

## Requisitos

- Node.js 20.19+ o 22.12+ y npm.
- Un proyecto Supabase propio para habilitar autenticación, eventos, mensajes y fotos.

## Desarrollo local

1. Instalá las dependencias:

   ```sh
   npm install
   ```

2. Para instalar el esquema manualmente, abrí el **SQL Editor** de Supabase, pegá el contenido de [`supabase/schema.sql`](./supabase/schema.sql) y ejecutalo. Crea las tablas, índices, políticas RLS, el bucket privado para fotos y la publicación de Realtime. El mismo SQL está registrado como migración inicial en [`supabase/migrations/20261221230000_initial_schema.sql`](./supabase/migrations/20261221230000_initial_schema.sql).
3. En Supabase, abrí **Project Settings → API** y copiá la URL del proyecto y la clave publicable (`publishable`, o la clave heredada `anon`). Nunca uses `service_role` ni una clave secreta en el navegador.
4. Copiá `.env.example` a `.env` y completá:

   ```dotenv
   VITE_SUPABASE_URL=https://TU-PROJECT-REF.supabase.co
   VITE_SUPABASE_ANON_KEY=TU_CLAVE_PUBLICABLE
   ```

   Las variables `VITE_` se incluyen en el bundle público: solo deben contener la URL y la clave publicable de Supabase. La seguridad depende de RLS, no de ocultar esa clave.
5. En **Authentication → URL Configuration**, agregá `http://localhost:5173` a Site URL / Redirect URLs.
6. Iniciá la aplicación:

   ```sh
   npm run dev
   ```

   Abrí la dirección que Vite muestra (normalmente `http://localhost:5173`). Para comprobar la versión de producción: `npm run build` y luego `npm run preview`.

La plataforma no ofrece registro: iniciá sesión con la cuenta propietaria creada en Supabase.

## Flujos disponibles

- `/`: inicio de sesión privado.
- `/dashboard`: crear, editar y eliminar eventos (solo para la cuenta propietaria).
- `/events/:id`: QR, apertura/cierre de recepción, ajustes de estilo de la pantalla en vivo y eliminación de mensajes.
- `/join/:publicId`: formulario público para enviar texto, nombre opcional y fotos JPG/PNG/WebP; las imágenes mayores a 1 MB se optimizan en el navegador antes de subirlas y se limitan a 5 MB.
- `/live/:publicId`: galería pública a pantalla completa con el QR real del evento. Los estilos de mosaico muestran fotos aprobadas con su nombre y mensaje, rotan según el intervalo elegido (5, 8, 12 o 15 segundos) y buscan novedades cada cinco segundos. El estilo **Muro morado** presenta una foto por vez, muestra el nombre del evento y los datos originales de cada publicación, cambia cada ocho segundos y consulta novedades cada 15 segundos.
- El estilo **Revista** muestra una publicación aprobada por vez como una tapa de dos páginas, con foto, saludo y nombre; pasa la hoja cada ocho segundos y consulta novedades cada 15 segundos. En la pantalla en vivo, elegí **Revista** en los ajustes del evento para abrir esta presentación.

Las rutas de administración requieren una sesión. Los invitados no necesitan cuenta. Los mensajes nuevos se publican automáticamente en la pantalla en vivo; el anfitrión puede eliminarlos desde el panel del evento. Esto permite que cualquier invitado con el enlace publique contenido visible para todos.

## Seguridad y datos

- `supabase/schema.sql` activa RLS y restringe toda la administración a la única cuenta de `platform_owner`; los invitados siguen enviando mensajes sin cuenta.
- La migración `20261227063000_single_platform_owner.sql` registra como propietario único al dueño de los eventos existentes cuando todos pertenecen a una sola cuenta. Si hay eventos de varias cuentas, la migración no elige a nadie: cargá manualmente en `public.platform_owner` el UUID de tu usuario de Supabase antes de administrar eventos.
- Para impedir también que se creen cuentas desde la API de autenticación, desactivá **Allow new users to sign up** en **Supabase → Authentication → Settings → User Signups**. Creá la cuenta propietaria desde **Authentication → Users**; los invitados no necesitan cuenta.
- Las funciones RPC públicas consultan un único evento por su identificador de invitación; los invitados no tienen lectura directa de las tablas. Pueden publicar mensajes en eventos abiertos.
- El bucket `event-photos` es privado. Las fotos se leen mediante URL firmadas solo para el anfitrión o cuando el mensaje fue aprobado. Las fotos de invitados se reciben mediante la función `event-photo-upload`, que valida que el evento siga abierto y usa la clave de servicio solo del lado servidor.
- No se usa ni se necesita `service_role` en el frontend. Para limitar spam antes de publicar, configurá CAPTCHA/rate limiting en Supabase o delante de los formularios; RLS no es un sistema de limitación de frecuencia.
- El borrado de un evento elimina sus filas relacionadas, pero no elimina automáticamente los objetos del bucket. Eliminá esas fotos desde Storage si necesitás purgar también los archivos.

## Publicar en GitHub y Cloudflare Pages

El repositorio está preparado para GitHub: `.gitignore` excluye `.env`, `node_modules`, `dist` y archivos locales de Wrangler. No subas secretos.

Para conectar la **Supabase GitHub Integration**, elegí `federicocabrera1990-ui/eventora-platform` y usá `.` como *Working directory* (la carpeta `supabase/` está en la raíz). [`supabase/config.toml`](./supabase/config.toml) habilita migraciones y declara la Edge Function de fotos. No se necesita un workflow de GitHub Actions adicional.

Las migraciones crean el esquema, configuran la publicación automática y habilitan los estilos y la velocidad de la presentación por evento. Revisá las opciones de despliegue de la integración antes de habilitar **Deploy to production**: activarla aplica automáticamente las migraciones nuevas de `main` al proyecto. La migración `20261221233200_auto_publish_messages.sql` también publica los mensajes que estuvieran pendientes. Para ver fotos, además configurá `EVENTORA_SERVICE_ROLE_KEY` como secreto de la Edge Function en Supabase; nunca la guardes en GitHub ni en este repositorio.

Para habilitar la lectura y subida segura de fotos, instalá Supabase CLI y desplegá ambas funciones desde la raíz del proyecto:

```sh
supabase login
supabase link --project-ref TU-PROJECT-REF
supabase secrets set EVENTORA_SERVICE_ROLE_KEY=TU_SECRET_KEY
supabase functions deploy event-photo-url
supabase functions deploy event-photo-upload
```

La clave secreta queda únicamente en el secreto `EVENTORA_SERVICE_ROLE_KEY` de Supabase Edge Functions; nunca la pongas en `.env`, Cloudflare Pages ni el código del navegador. `event-photo-url` valida el mensaje antes de firmar una URL temporal, y `event-photo-upload` valida el evento abierto, el tipo y el tamaño antes de guardar la foto y publicar el mensaje.

En Cloudflare Pages, conectá el repositorio y configurá:

- **Framework preset:** Vite
- **Build command:** `npm run build`
- **Build output directory:** `dist`
- **Environment variables:** `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` (clave publicable)

El Worker de Cloudflare usa el nombre DNS-safe `fefo-dj` de [`wrangler.jsonc`](./wrangler.jsonc); la marca visible de la página es `fefo_dj_`. Si se cambia el nombre del Worker, hay que compartir los QR nuevos y actualizar los Redirect URLs de Supabase.

Cloudflare maneja el fallback de rutas SPA automáticamente cuando no hay un `404.html`; en Workers Static Assets, usá `not_found_handling = "single-page-application"`. No agregues una regla `/* /index.html 200` en `public/_redirects`, porque puede crear un bucle al desplegar como Worker. Después del primer deploy, agregá el dominio público a **Authentication → URL Configuration → Redirect URLs** en Supabase. Cloudflare no ejecuta migraciones; estas se gestionan desde la Supabase GitHub Integration o manualmente en Supabase.

## Estado de configuración

La autenticación, persistencia y mensajes en vivo quedan habilitados al aplicar el SQL e ingresar las credenciales propias en `.env` (y en las variables de compilación de Cloudflare para producción). La lectura y subida segura de fotos requieren desplegar ambas Edge Functions y configurar el secreto `EVENTORA_SERVICE_ROLE_KEY` en Supabase.
