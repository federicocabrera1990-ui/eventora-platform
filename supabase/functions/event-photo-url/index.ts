import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function response(body: Record<string, string>, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return response({ error: "Método no permitido." }, 405);

  const projectUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("EVENTORA_SERVICE_ROLE_KEY");
  if (!projectUrl || !anonKey || !serviceRoleKey) {
    console.error("Faltan secretos requeridos para firmar fotos.");
    return response({ error: "La función de fotos no está configurada." }, 500);
  }

  let publicId: string;
  let photoPath: string;
  try {
    const body = await request.json();
    publicId = body.public_id;
    photoPath = body.photo_path;
  } catch {
    return response({ error: "La solicitud no contiene JSON válido." }, 400);
  }
  if (
    typeof publicId !== "string"
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(publicId)
    || typeof photoPath !== "string"
    || !photoPath.startsWith(`${publicId}/`)
    || photoPath.length > 200
  ) {
    return response({ error: "El evento o la foto indicados no son válidos." }, 400);
  }

  const admin = createClient(projectUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
  let userId: string | null = null;
  const token = request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (token && token !== anonKey) {
    const authClient = createClient(projectUrl, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await authClient.auth.getUser(token);
    if (!error) userId = data.user.id;
  }

  const { data: event, error: eventError } = await admin
    .from("events")
    .select("id, owner_id")
    .eq("public_id", publicId)
    .maybeSingle();
  if (eventError) {
    console.error("No se pudo validar el evento:", eventError.message);
    return response({ error: "No se pudo validar el evento." }, 500);
  }
  if (!event) return response({ error: "No se encontró el evento." }, 404);

  const { data: message, error: messageError } = await admin
    .from("messages")
    .select("status")
    .eq("event_id", event.id)
    .eq("photo_path", photoPath)
    .maybeSingle();
  if (messageError) {
    console.error("No se pudo validar la foto:", messageError.message);
    return response({ error: "No se pudo validar la foto." }, 500);
  }
  if (!message || (message.status !== "approved" && event.owner_id !== userId)) {
    return response({ error: "No tenés permiso para ver esta foto." }, 403);
  }

  const { data, error: signingError } = await admin.storage.from("event-photos").createSignedUrl(photoPath, 3600);
  if (signingError) {
    console.error("No se pudo firmar la foto:", signingError.message);
    return response({ error: "No se pudo cargar la foto." }, 500);
  }
  return response({ signedUrl: data.signedUrl }, 200);
});
