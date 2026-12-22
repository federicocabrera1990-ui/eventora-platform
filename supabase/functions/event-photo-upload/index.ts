import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const maxPhotoSize = 5 * 1024 * 1024;
const publicIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function response(body: Record<string, string>, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function hasValidImageSignature(type: string, bytes: Uint8Array) {
  if (type === "image/jpeg") return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (type === "image/png") return bytes.subarray(0, 8).join(",") === "137,80,78,71,13,10,26,10";
  if (type === "image/webp") {
    const header = new TextDecoder().decode(bytes.subarray(0, 4));
    const format = new TextDecoder().decode(bytes.subarray(8, 12));
    return header === "RIFF" && format === "WEBP";
  }
  return false;
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return response({ error: "Método no permitido." }, 405);

  const projectUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("EVENTORA_SERVICE_ROLE_KEY");
  if (!projectUrl || !serviceRoleKey) {
    console.error("Faltan secretos requeridos para recibir fotos.");
    return response({ error: "La función de fotos no está configurada." }, 500);
  }

  const contentLength = Number(request.headers.get("Content-Length"));
  if (Number.isFinite(contentLength) && contentLength > maxPhotoSize + 128 * 1024) {
    return response({ error: "La foto no puede superar los 5 MB después de prepararla." }, 413);
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return response({ error: "No se pudo leer la foto enviada." }, 400);
  }

  const publicId = form.get("public_id");
  const guestName = form.get("guest_name");
  const content = form.get("content");
  const photo = form.get("photo");
  if (
    typeof publicId !== "string"
    || !publicIdPattern.test(publicId)
    || typeof guestName !== "string"
    || typeof content !== "string"
    || !(photo instanceof File)
  ) {
    return response({ error: "Faltan datos válidos para enviar el recuerdo." }, 400);
  }

  const normalizedName = guestName.trim();
  const normalizedContent = content.trim();
  if (normalizedName.length > 80 || normalizedContent.length > 1000) {
    return response({ error: "El nombre o el mensaje son demasiado largos." }, 400);
  }
  if (!normalizedContent && !photo.size) {
    return response({ error: "Escribí un mensaje o elegí una foto." }, 400);
  }
  if (photo.size === 0 || photo.size > maxPhotoSize) {
    return response({ error: "La foto debe pesar menos de 5 MB." }, 413);
  }
  if (!["image/jpeg", "image/png", "image/webp"].includes(photo.type)) {
    return response({ error: "Usá una imagen JPG, PNG o WebP." }, 415);
  }
  const photoBytes = new Uint8Array(await photo.arrayBuffer());
  if (!hasValidImageSignature(photo.type, photoBytes)) {
    return response({ error: "El archivo no parece ser una imagen JPG, PNG o WebP válida." }, 415);
  }

  const admin = createClient(projectUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: event, error: eventError } = await admin
    .from("events")
    .select("id, is_open")
    .eq("public_id", publicId)
    .maybeSingle();
  if (eventError) {
    console.error("No se pudo validar el evento para subir la foto:", eventError.message);
    return response({ error: "No se pudo validar el evento." }, 500);
  }
  if (!event) return response({ error: "No se encontró este evento." }, 404);
  if (!event.is_open) return response({ error: "La recepción de recuerdos está cerrada." }, 409);

  const extension = photo.type === "image/jpeg" ? "jpg" : photo.type === "image/png" ? "png" : "webp";
  const photoPath = `${publicId}/${crypto.randomUUID()}.${extension}`;
  const { error: uploadError } = await admin.storage
    .from("event-photos")
    .upload(photoPath, photo, { contentType: photo.type, upsert: false });
  if (uploadError) {
    console.error("No se pudo subir la foto del evento:", uploadError.message);
    return response({ error: "No se pudo subir la foto. Intentá de nuevo." }, 500);
  }

  const { error: insertError } = await admin.from("messages").insert({
    event_id: event.id,
    guest_name: normalizedName || null,
    content: normalizedContent || null,
    photo_path: photoPath,
    status: "approved",
  });
  if (insertError) {
    console.error("No se pudo publicar el recuerdo con foto:", insertError.message);
    const { error: cleanupError } = await admin.storage.from("event-photos").remove([photoPath]);
    if (cleanupError) console.error("No se pudo limpiar una foto sin mensaje:", cleanupError.message);
    return response({ error: "La foto se subió, pero no se pudo publicar el recuerdo." }, 500);
  }

  return response({ message: "¡Gracias por compartir!" }, 201);
});
