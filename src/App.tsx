import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Link, Navigate, Outlet, Route, Routes, useNavigate, useParams } from "react-router-dom";
import { QRCodeCanvas } from "qrcode.react";
import type { Session } from "@supabase/supabase-js";
import { isSupabaseConfigured, requireSupabase, supabase } from "./lib/supabase";
import type { EventRecord, GuestEvent, LiveTheme, MessageRecord, SlideshowInterval } from "./lib/types";

const client = () => requireSupabase();
const maxPhotoSize = 5 * 1024 * 1024;
const photoOptimizationThreshold = 1024 * 1024;
const targetPhotoSize = 1024 * 1024;
const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : "Ocurrió un error inesperado.";
const dateLabel = (value: string | null) =>
  value ? new Date(value).toLocaleString("es", { dateStyle: "medium", timeStyle: "short" }) : "Fecha por definir";
const photoGalleryCapacityFor = (width: number) => width <= 700 ? 3 : width <= 1000 ? 4 : 5;
const liveThemeOptions: { value: LiveTheme; label: string; description: string }[] = [
  { value: "neon", label: "Diseño de referencia", description: "Mosaico cálido y simple" },
  { value: "elegant", label: "Noche elegante", description: "Oscuro con detalles dorados" },
  { value: "fiesta", label: "Fiesta luminosa", description: "Claro, cálido y alegre" },
  { value: "purple", label: "Muro morado", description: "Foto tipo polaroid con nombre y mensaje" },
  { value: "magazine", label: "Revista", description: "Cada invitado en la tapa de los XV" },
];
const slideshowIntervalOptions: { value: SlideshowInterval; label: string }[] = [
  { value: 5, label: "5 segundos" },
  { value: 8, label: "8 segundos" },
  { value: 12, label: "12 segundos" },
  { value: 15, label: "15 segundos" },
];

async function compressPhoto(file: File): Promise<File> {
  const sourceUrl = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = sourceUrl;
    try {
      await image.decode();
    } catch {
      throw new Error("No se pudo preparar la foto. Elegí una imagen JPG, PNG o WebP.");
    }

    const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
    let width = Math.max(1, Math.round(image.naturalWidth * scale));
    let height = Math.max(1, Math.round(image.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("No se pudo preparar la foto en este navegador.");

    for (let attempt = 0; attempt < 7; attempt++) {
      canvas.width = width;
      canvas.height = height;
      context.fillStyle = "#fff";
      context.fillRect(0, 0, width, height);
      context.drawImage(image, 0, 0, width, height);
      const quality = Math.max(0.52, 0.82 - attempt * 0.05);
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (result) => result ? resolve(result) : reject(new Error("No se pudo comprimir la foto.")),
          "image/jpeg",
          quality,
        );
      });
      if (blob.size <= targetPhotoSize || (attempt === 6 && blob.size <= maxPhotoSize)) {
        const name = file.name.replace(/\.[^.]+$/, "") || "recuerdo";
        return new File([blob], `${name}.jpg`, { type: "image/jpeg", lastModified: Date.now() });
      }
      if (attempt % 2 === 1) {
        width = Math.max(1, Math.floor(width * 0.85));
        height = Math.max(1, Math.floor(height * 0.85));
      }
    }

    throw new Error("No se pudo reducir la foto a menos de 5 MB. Elegí otra imagen.");
  } finally {
    URL.revokeObjectURL(sourceUrl);
  }
}

function preloadImage(source: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve();
    image.onerror = () => reject(new Error("La imagen no se pudo cargar."));
    image.src = source;
    if (image.complete) {
      if (image.naturalWidth > 0) resolve();
      else reject(new Error("La imagen no se pudo cargar."));
    }
  });
}

async function photoToJpegDataUrl(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error("No se pudo descargar una foto.");
  const blob = await response.blob();
  const sourceUrl = URL.createObjectURL(blob);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const nextImage = new Image();
      nextImage.onload = () => resolve(nextImage);
      nextImage.onerror = () => reject(new Error("No se pudo preparar una foto."));
      nextImage.src = sourceUrl;
    });
    const scale = Math.min(1, 2200 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("No se pudo preparar una foto.");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.88);
  } finally {
    URL.revokeObjectURL(sourceUrl);
  }
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);

  useEffect(() => {
    if (!supabase) {
      setAuthReady(true);
      return;
    }
    let active = true;
    supabase.auth.getSession().then(({ data, error }) => {
      if (error) console.error("No se pudo recuperar la sesión:", error.message);
      if (active) {
        setSession(data.session);
        setAuthReady(true);
      }
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setAuthReady(true);
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  if (!authReady) return <main className="center-screen"><p>Cargando fefo_dj_…</p></main>;
  if (!isSupabaseConfigured && window.location.pathname !== "/") {
    return <PublicShell><h1>Falta conectar Supabase</h1><p className="muted">Configurá las variables de entorno indicadas en el README para usar fefo_dj_.</p></PublicShell>;
  }
  return (
    <Routes>
      <Route path="/" element={session ? <Navigate to="/dashboard" replace /> : <AuthPage />} />
      <Route element={<Protected session={session} />}>
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/events/:id" element={<EventManager />} />
      </Route>
      <Route path="/join/:publicId" element={<GuestPage />} />
      <Route path="/live/:publicId" element={<LivePage />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}

function Protected({ session }: { session: Session | null }) {
  const [isOwner, setIsOwner] = useState<boolean | null>(null);
  const [error, setError] = useState("");
  async function signOut() {
    const { error: signOutError } = await client().auth.signOut();
    if (signOutError) setError(signOutError.message);
  }
  useEffect(() => {
    if (!session) return;
    let active = true;
    client().rpc("is_platform_owner").then(({ data, error: ownerError }) => {
      if (!active) return;
      if (ownerError) setError(ownerError.message);
      else setIsOwner(data === true);
    });
    return () => { active = false; };
  }, [session]);

  if (!session) return <Navigate to="/" replace />;
  if (error) return <PublicShell><h1>No se pudo verificar el acceso</h1><p className="notice error">{error}</p></PublicShell>;
  if (isOwner === null) return <main className="center-screen"><p>Verificando acceso…</p></main>;
  if (!isOwner) return <PublicShell><h1>Acceso exclusivo</h1><p className="muted">Esta plataforma es privada y solo su propietario puede administrar eventos.</p><button className="button primary" onClick={() => void signOut()}>Cerrar sesión</button></PublicShell>;
  return <Outlet />;
}

function AuthPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setNotice("");
    try {
      const result = await client().auth.signInWithPassword({ email, password });
      if (result.error) throw result.error;
    } catch (error) {
      setNotice(messageOf(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-layout">
      <section className="auth-story">
        <Link className="brand brand-light" to="/">fefo_dj<span>_</span></Link>
        <div>
          <p className="eyebrow">CADA MOMENTO, EN COMÚN</p>
          <h1>Las historias de tu evento, en un solo lugar.</h1>
          <p className="story-copy">Compartí un QR, recibí fotos y mensajes, y elegí qué recuerdos se muestran en vivo.</p>
        </div>
        <p className="story-foot">Hecho para celebrar juntos.</p>
      </section>
      <section className="auth-panel">
        <div className="auth-card">
          <p className="eyebrow">ACCESO PRIVADO</p>
          <h2>Iniciá sesión</h2>
          <p className="muted">Administrá tus eventos y recuerdos.</p>
          {!isSupabaseConfigured && <div className="notice warning">Para comenzar, configurá las credenciales de Supabase en <code>.env</code>.</div>}
          <form onSubmit={submit} className="stack">
            <label>Correo electrónico<input required type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
            <label>Contraseña<input required type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
            {notice && <p className="notice" role="status">{notice}</p>}
            <button className="button primary wide" disabled={busy || !isSupabaseConfigured}>{busy ? "Un momento…" : "Iniciar sesión"}</button>
          </form>
        </div>
      </section>
    </main>
  );
}

function Dashboard() {
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<EventRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [eventDate, setEventDate] = useState("");

  async function loadEvents() {
    setLoading(true);
    const { data, error: loadError } = await client().from("events").select("*").order("created_at", { ascending: false });
    if (loadError) setError(loadError.message);
    else setEvents(data as EventRecord[]);
    setLoading(false);
  }
  useEffect(() => { void loadEvents(); }, []);

  function startCreate() {
    setEditing(null); setTitle(""); setDescription(""); setEventDate(""); setShowForm(true); setError("");
  }
  function startEdit(item: EventRecord) {
    setEditing(item); setTitle(item.title); setDescription(item.description ?? "");
    setEventDate(item.event_date ? new Date(item.event_date).toISOString().slice(0, 16) : "");
    setShowForm(true); setError("");
  }
  async function saveEvent(event: FormEvent) {
    event.preventDefault();
    setSaving(true); setError("");
    const payload = { title: title.trim(), description: description.trim() || null, event_date: eventDate ? new Date(eventDate).toISOString() : null };
    const result = editing
      ? await client().from("events").update(payload).eq("id", editing.id)
      : await client().from("events").insert(payload);
    setSaving(false);
    if (result.error) { setError(result.error.message); return; }
    setShowForm(false);
    await loadEvents();
  }
  async function deleteEvent(item: EventRecord) {
    if (!window.confirm(`¿Eliminar “${item.title}” y sus mensajes? Esta acción no se puede deshacer.`)) return;
    const { error: deleteError } = await client().from("events").delete().eq("id", item.id);
    if (deleteError) setError(deleteError.message);
    else await loadEvents();
  }
  async function signOut() {
    const { error: signOutError } = await client().auth.signOut();
    if (signOutError) setError(signOutError.message);
  }

  return (
    <AppFrame onSignOut={signOut}>
      <header className="page-heading">
        <div><p className="eyebrow">TU ESPACIO</p><h1>Tus eventos</h1><p className="muted">Creá un evento y empezá a coleccionar recuerdos.</p></div>
        <button className="button primary" onClick={startCreate}>＋ Crear evento</button>
      </header>
      <section className="steps-guide panel" aria-label="Cómo usar fefo_dj_">
        <p className="eyebrow">TRES PASOS PARA EMPEZAR</p>
        <ol>
          <li><span>1</span><div><strong>Creá un evento</strong><p>Poné el nombre y la fecha.</p></div></li>
          <li><span>2</span><div><strong>Compartí el QR</strong><p>Descargalo o mostralo en pantalla.</p></div></li>
          <li><span>3</span><div><strong>Personalizá la pantalla</strong><p>Elegí un estilo y abrí la presentación en vivo.</p></div></li>
        </ol>
      </section>
      {error && <p className="notice error" role="alert">{error}</p>}
      {showForm && (
        <form className="event-form panel stack" onSubmit={saveEvent}>
          <div className="form-heading"><h2>{editing ? "Editar evento" : "Nuevo evento"}</h2><button className="text-button" type="button" onClick={() => setShowForm(false)}>Cancelar</button></div>
          <label>Nombre del evento<input required maxLength={100} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ej. Cumpleaños de Ana" /></label>
          <label>Descripción / texto de portada<textarea maxLength={1000} rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Ej. Mis XV años" /></label>
          <label>Fecha y hora<input type="datetime-local" value={eventDate} onChange={(e) => setEventDate(e.target.value)} /></label>
          <button className="button primary" disabled={saving}>{saving ? "Guardando…" : editing ? "Guardar cambios" : "Crear evento"}</button>
        </form>
      )}
      {loading ? <p className="muted">Cargando eventos…</p> : events.length === 0 ? (
        <section className="empty panel"><span className="empty-icon">✳</span><h2>Tu próximo gran recuerdo empieza acá</h2><p className="muted">Creá tu primer evento y compartí el QR con tus invitados.</p><button className="button primary" onClick={startCreate}>Crear mi primer evento</button></section>
      ) : (
        <section className="event-grid">{events.map((item) => (
          <article className="event-card panel" key={item.id}>
            <div className="card-topline"><span className={`status-pill ${item.is_open ? "open" : "closed"}`}>{item.is_open ? "Recibiendo recuerdos" : "Cerrado"}</span><button aria-label={`Editar ${item.title}`} className="icon-button" onClick={() => startEdit(item)}>Editar</button></div>
            <h2>{item.title}</h2><p className="muted">{dateLabel(item.event_date)}</p>
            <p className="description">{item.description || "Sin descripción"}</p>
            <div className="card-actions"><Link className="button primary" to={`/events/${item.id}`}>Administrar</Link><button className="button quiet" onClick={() => void deleteEvent(item)}>Eliminar</button></div>
          </article>
        ))}</section>
      )}
    </AppFrame>
  );
}

function EventManager() {
  const { id = "" } = useParams();
  const [event, setEvent] = useState<EventRecord | null>(null);
  const [messages, setMessages] = useState<MessageRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [draftLiveTheme, setDraftLiveTheme] = useState<LiveTheme | null>(null);
  const [draftSlideshowInterval, setDraftSlideshowInterval] = useState<SlideshowInterval | null>(null);
  const [savingDisplaySettings, setSavingDisplaySettings] = useState(false);
  const [displaySettingsSaved, setDisplaySettingsSaved] = useState(false);
  const [displaySettingsError, setDisplaySettingsError] = useState("");

  async function load() {
    const [{ data: eventData, error: eventError }, { data: messageData, error: messageError }] = await Promise.all([
      client().from("events").select("*").eq("id", id).single(),
      client().from("messages").select("*").eq("event_id", id).order("created_at", { ascending: false }),
    ]);
    if (eventError) setError(eventError.message);
    else setEvent(eventData as EventRecord);
    if (messageError) setError(messageError.message);
    else setMessages(messageData as MessageRecord[]);
    setLoading(false);
  }
  useEffect(() => {
    void load();
    const channel = client().channel(`manager-${id}`).on("postgres_changes", { event: "*", schema: "public", table: "messages", filter: `event_id=eq.${id}` }, () => { void load(); }).subscribe();
    return () => { void client().removeChannel(channel); };
  }, [id]);

  async function signOut() {
    const { error: signOutError } = await client().auth.signOut();
    if (signOutError) setError(signOutError.message);
  }

  async function removeMessage(message: MessageRecord) {
    if (!window.confirm("¿Eliminar este mensaje?")) return;
    setError("");
    const { error: deleteError } = await client().from("messages").delete().eq("id", message.id);
    if (deleteError) { setError(deleteError.message); return; }
    if (message.photo_path) {
      const { error: storageError } = await client().storage.from("event-photos").remove([message.photo_path]);
      if (storageError) setError(`El mensaje se eliminó, pero no se pudo borrar su foto: ${storageError.message}`);
    }
    await load();
  }
  async function saveDisplaySettings() {
    if (!event) return;
    setSavingDisplaySettings(true);
    setDisplaySettingsError("");
    setDisplaySettingsSaved(false);
    try {
      const { data, error: updateError } = await client().from("events").update({
        live_theme: draftLiveTheme ?? event.live_theme,
        slideshow_interval: draftSlideshowInterval ?? event.slideshow_interval,
      }).eq("id", id).select().single();
      if (updateError) { setDisplaySettingsError(updateError.message); return; }
      setEvent(data as EventRecord);
      setDraftLiveTheme(null);
      setDraftSlideshowInterval(null);
      setDisplaySettingsSaved(true);
    } catch (saveError) {
      setDisplaySettingsError(messageOf(saveError));
    } finally {
      setSavingDisplaySettings(false);
    }
  }

  async function generateEventPdf() {
    if (!event) return;
    setGeneratingPdf(true);
    setError("");
    try {
      const { jsPDF } = await import("jspdf");
      const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
      doc.setFillColor(250, 247, 240);
      doc.rect(0, 0, 297, 210, "F");
      doc.setTextColor(38, 29, 25);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(28);
      const titleLines = doc.splitTextToSize(event.title, 250) as string[];
      doc.text(titleLines, 23, 68);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(16);
      doc.setTextColor(112, 92, 82);
      doc.text("Álbum de recuerdos", 23, 88);
      if (event.event_date) {
        doc.setFontSize(12);
        doc.text(dateLabel(event.event_date), 23, 102);
      }
      if (event.description) {
        doc.setFontSize(13);
        doc.setTextColor(38, 29, 25);
        const descriptionLines = doc.splitTextToSize(event.description, 250) as string[];
        doc.text(descriptionLines, 23, 118);
      }
      doc.setFontSize(11);
      doc.setTextColor(112, 92, 82);
      doc.text(`Generado el ${new Date().toLocaleDateString("es", { dateStyle: "long" })}`, 23, 188);

      const photos = messages.filter(
        (message): message is MessageRecord & { photo_path: string } =>
          message.status === "approved" && Boolean(message.photo_path),
      );

      let addedPhotos = 0;
      for (const photo of photos) {
        try {
          const { data, error: urlError } = await client().functions.invoke<{ signedUrl: string }>(
            "event-photo-url",
            { body: { public_id: event.public_id, photo_path: photo.photo_path } },
          );
          if (urlError) throw urlError;
          if (!data?.signedUrl) throw new Error("No se pudo obtener una foto.");
          const imageUrl = await photoToJpegDataUrl(data.signedUrl);
          const properties = doc.getImageProperties(imageUrl);
          const maxWidth = 172;
          const maxHeight = 164;
          const scale = Math.min(maxWidth / properties.width, maxHeight / properties.height);
          const imageWidth = properties.width * scale;
          const imageHeight = properties.height * scale;

          doc.addPage("a4", "landscape");
          doc.setFillColor(250, 247, 240);
          doc.rect(0, 0, 297, 210, "F");
          doc.setFillColor(255, 255, 255);
          doc.roundedRect(12, 12, 185, 186, 4, 4, "F");
          const imageX = 12 + (185 - imageWidth) / 2;
          const imageY = 12 + (186 - imageHeight) / 2;
          doc.addImage(imageUrl, "JPEG", imageX, imageY, imageWidth, imageHeight);

          doc.setTextColor(38, 29, 25);
          doc.setFont("helvetica", "bold");
          doc.setFontSize(18);
          doc.text(photo.guest_name || "Invitado", 210, 48, { maxWidth: 72 });
          doc.setFont("helvetica", "normal");
          doc.setFontSize(11);
          doc.setTextColor(112, 92, 82);
          doc.text(new Date(photo.created_at).toLocaleString("es", { dateStyle: "medium", timeStyle: "short" }), 210, 58, { maxWidth: 72 });
          if (photo.content) {
            doc.setTextColor(38, 29, 25);
            doc.setFontSize(13);
            const messageLines = doc.splitTextToSize(photo.content, 72) as string[];
            doc.text(messageLines, 210, 74, { maxWidth: 72 });
          }
          doc.setFontSize(9);
          doc.setTextColor(112, 92, 82);
          doc.text(`${addedPhotos + 1} / ${photos.length}`, 210, 188);
          addedPhotos += 1;
        } catch {
          // Una foto dañada no impide descargar el resto del álbum.
        }
      }

      if (photos.length === 0) {
        doc.addPage("a4", "landscape");
        doc.setFillColor(250, 247, 240);
        doc.rect(0, 0, 297, 210, "F");
        doc.setTextColor(112, 92, 82);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(18);
        doc.text("Este evento todavía no tiene fotos.", 148.5, 105, { align: "center" });
      } else if (addedPhotos === 0) {
        doc.addPage("a4", "landscape");
        doc.setFillColor(250, 247, 240);
        doc.rect(0, 0, 297, 210, "F");
        doc.setTextColor(112, 92, 82);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(18);
        doc.text("No se pudieron cargar las fotos para el álbum.", 148.5, 105, { align: "center" });
      }

      const safeTitle = event.title
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-zA-Z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .toLowerCase() || "evento";
      doc.save(`${safeTitle}-recuerdos.pdf`);
    } catch (pdfError) {
      setError(messageOf(pdfError));
    } finally {
      setGeneratingPdf(false);
    }
  }

  async function finalizeEvent() {
    if (!event) return;
    if (!window.confirm(`¿Finalizar “${event.title}”? Se cerrará la recepción de recuerdos y se descargará un PDF con las fotos.`)) return;
    await generateEventPdf();
    const { data, error: updateError } = await client().from("events").update({ is_open: false }).eq("id", id).select().single();
    if (updateError) setError(updateError.message);
    else setEvent(data as EventRecord);
  }
  async function toggleOpen() {
    if (!event) return;
    const { data, error: updateError } = await client().from("events").update({ is_open: !event.is_open }).eq("id", id).select().single();
    if (updateError) setError(updateError.message);
    else setEvent(data as EventRecord);
  }

  if (loading) return <AppFrame onSignOut={signOut}><p className="muted">Cargando evento…</p></AppFrame>;
  if (!event) return <AppFrame onSignOut={signOut}><p className="notice error">{error || "No se encontró el evento."}</p><Link to="/dashboard" className="text-button">Volver a eventos</Link></AppFrame>;
  const joinUrl = `${window.location.origin}/join/${event.public_id}`;
  const selectedTheme = draftLiveTheme ?? event.live_theme;
  const selectedSlideshowInterval = draftSlideshowInterval ?? event.slideshow_interval;
  const purpleThemeSelected = selectedTheme === "purple";
  const singlePhotoThemeSelected = purpleThemeSelected || selectedTheme === "magazine";
  const displaySettingsChanged = selectedTheme !== event.live_theme || (!singlePhotoThemeSelected && selectedSlideshowInterval !== event.slideshow_interval);
  return (
    <AppFrame onSignOut={signOut}>
      <Link to="/dashboard" className="back-link">← Todos los eventos</Link>
      <header className="page-heading manager-heading">
        <div><p className="eyebrow">ADMINISTRÁ TU EVENTO</p><h1>{event.title}</h1><p className="muted">{dateLabel(event.event_date)}</p></div>
        {event.is_open ? (
          <div className="card-actions">
            <button className="button quiet" disabled={generatingPdf} onClick={() => void generateEventPdf()}>
              {generatingPdf ? "Creando álbum PDF…" : "Descargar fotos en PDF"}
            </button>
            <button className="button primary" disabled={generatingPdf} onClick={() => void finalizeEvent()}>
              {generatingPdf ? "Creando álbum PDF…" : "Finalizar evento"}
            </button>
          </div>
        ) : (
          <div className="card-actions">
            <button className="button primary" onClick={() => void toggleOpen()}>Reanudar recepción</button>
            <button className="button quiet" disabled={generatingPdf} onClick={() => void generateEventPdf()}>
              {generatingPdf ? "Creando PDF…" : "Descargar álbum PDF"}
            </button>
          </div>
        )}
      </header>
      {error && <p className="notice error" role="alert">{error}</p>}
      <section className="display-settings panel">
        <div className="display-settings-heading">
          <p className="eyebrow">PERSONALIZÁ TU EVENTO</p>
          <h2>Estilo de la pantalla en vivo</h2>
          <p className="muted">Elegí cómo querés mostrar los recuerdos en la pantalla.</p>
        </div>
        <fieldset className="theme-fieldset">
          <legend>Elegí un estilo</legend>
          <div className="theme-options">
            {liveThemeOptions.map((option) => <label className={`theme-option${selectedTheme === option.value ? " selected" : ""}`} key={option.value}>
              <input type="radio" name={`live-theme-${event.id}`} value={option.value} checked={selectedTheme === option.value} disabled={savingDisplaySettings} onChange={() => { setDraftLiveTheme(option.value === event.live_theme ? null : option.value); setDisplaySettingsSaved(false); }} />
              <span className={`theme-swatch theme-swatch--${option.value}`} aria-hidden="true" />
              <span className="theme-option-copy"><strong>{option.label}</strong><span>{option.description}</span></span>
            </label>)}
          </div>
        </fieldset>
        <div className="display-settings-controls">
          {singlePhotoThemeSelected ? <div className="interval-setting"><strong>Rotación de {selectedTheme === "magazine" ? "Revista" : "Muro morado"}</strong><span>Una publicación nueva cada 8 segundos.</span></div> : <label className="interval-setting">Mover la galería cada
            <select value={selectedSlideshowInterval} disabled={savingDisplaySettings} onChange={(changeEvent) => {
              const selected = slideshowIntervalOptions.find((option) => option.value === Number(changeEvent.currentTarget.value));
              if (selected) { setDraftSlideshowInterval(selected.value === event.slideshow_interval ? null : selected.value); setDisplaySettingsSaved(false); }
            }}>
              {slideshowIntervalOptions.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}
            </select>
          </label>}
          <button className="button primary" disabled={!displaySettingsChanged || savingDisplaySettings} onClick={() => void saveDisplaySettings()}>{savingDisplaySettings ? "Guardando…" : "Guardar cambios de pantalla"}</button>
        </div>
        <p className="display-settings-help">{singlePhotoThemeSelected ? `${selectedTheme === "magazine" ? "Revista presenta cada invitado en una tapa de dos páginas" : "Muro morado muestra una foto por vez"}, prioriza las publicaciones más nuevas y busca novedades cada 15 segundos.` : "Las fotos nuevas aparecen primero y la pantalla se actualiza sola cada 5 segundos."}</p>
        {displaySettingsError && <p className="notice error" role="alert">{displaySettingsError}</p>}
        {displaySettingsSaved && <p className="notice" role="status">Estilo guardado. La pantalla en vivo se actualizará en unos segundos.</p>}
      </section>
      <section className="manage-grid">
        <div className="panel qr-panel">
          <p className="eyebrow">PASO 1 · INVITÁ</p><h2>Compartí el QR</h2>
          <p className="muted">Descargalo para imprimirlo o abrí la pantalla en vivo para que tus invitados lo escaneen.</p>
          <InviteQr publicId={event.public_id} size={190} downloadable />
          <a className="button primary wide" href={joinUrl} target="_blank" rel="noreferrer">Probar el enlace de invitados ↗</a>
          <p className="copy-link">Enlace para invitados: {joinUrl}</p>
          <Link className="button quiet wide" to={`/live/${event.public_id}`} target="_blank">PASO 2 · Abrir pantalla en vivo ↗</Link>
          <p className="qr-help">Dejala abierta durante el evento. Los recuerdos aparecen automáticamente.</p>
        </div>
        <div className="panel moderation-panel"><div className="section-title"><div><p className="eyebrow">RECUERDOS DEL EVENTO</p><h2>Mensajes y fotos</h2><p className="muted">Se muestran automáticamente. Si hace falta, podés eliminarlos desde acá.</p></div><span className="count-badge">{messages.length} recuerdos</span></div>
          {messages.length === 0 ? <p className="empty-small muted">Todavía no hay recuerdos. Compartí el QR para empezar.</p> : <div className="message-list">{messages.map((message) => <MessageCard key={message.id} message={message} publicId={event.public_id} onDelete={() => void removeMessage(message)} />)}</div>}
        </div>
      </section>
    </AppFrame>
  );
}

function InviteQr({ publicId, size, downloadable = false }: { publicId: string; size: number; downloadable?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const joinUrl = `${window.location.origin}/join/${publicId}`;

  function download() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const link = document.createElement("a");
    link.href = canvas.toDataURL("image/png");
    link.download = `fefo_dj-${publicId}-qr.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  return <div className="invite-qr">
    <div className="qr-box">
      <QRCodeCanvas
        ref={canvasRef}
        value={joinUrl}
        size={downloadable ? 512 : size}
        style={downloadable ? { height: size, width: size } : undefined}
        level="H"
        includeMargin
        bgColor="#ffffff"
        aria-label="Código QR para entrar al evento"
      />
    </div>
    {downloadable && <button className="button quiet wide" type="button" onClick={download}>Descargar QR (PNG)</button>}
  </div>;
}

function MessageCard({ message, publicId, onDelete }: { message: MessageRecord; publicId: string; onDelete: () => void }) {
  return <article className="message-card">
    <div className="message-meta"><strong>{message.guest_name || "Invitado"}</strong><time>{new Date(message.created_at).toLocaleString("es", { dateStyle: "short", timeStyle: "short" })}</time><span className="status-pill open">Publicado</span></div>
    {message.content && <p className="message-copy">{message.content}</p>}
    {message.photo_path && <PhotoDisplay path={message.photo_path} publicId={publicId} alt={`Foto enviada por ${message.guest_name || "un invitado"}`} className="message-photo" />}
    <div className="message-actions"><button className="text-button danger-text" onClick={onDelete}>Eliminar</button></div>
  </article>;
}

function GuestPage() {
  const { publicId = "" } = useParams();
  const [event, setEvent] = useState<GuestEvent | null>(null);
  const [loading, setLoading] = useState(true);
  const [guestName, setGuestName] = useState("");
  const [content, setContent] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    client().rpc("get_public_event", { p_public_id: publicId }).maybeSingle().then(({ data, error: fetchError }) => {
      if (!active) return;
      if (fetchError) setError(fetchError.message);
      setEvent(data as GuestEvent | null);
      setLoading(false);
    });
    return () => { active = false; };
  }, [publicId]);
  async function submit(eventSubmit: FormEvent) {
    eventSubmit.preventDefault();
    if (!event || (!content.trim() && !photo)) { setError("Escribí un mensaje o elegí una foto."); return; }
    setBusy(true); setError("");
    setBusyLabel(photo ? "Reduciendo y preparando la foto…" : "Enviando tu mensaje…");
    try {
      if (photo) {
        if (!["image/jpeg", "image/png", "image/webp"].includes(photo.type)) throw new Error("Usá una imagen JPG, PNG o WebP.");
        const uploadPhoto = photo.size > photoOptimizationThreshold ? await compressPhoto(photo) : photo;
        setBusyLabel("Subiendo la foto…");
        const form = new FormData();
        form.set("public_id", event.public_id);
        form.set("guest_name", guestName);
        form.set("content", content);
        form.set("photo", uploadPhoto, uploadPhoto.name);
        const { error: uploadError } = await client().functions.invoke("event-photo-upload", { body: form });
        if (uploadError) {
          if (uploadError.context instanceof Response) {
            const errorBody: unknown = await uploadError.context.clone().json();
            if (typeof errorBody === "object" && errorBody !== null && "error" in errorBody && typeof errorBody.error === "string") {
              throw new Error(errorBody.error);
            }
          }
          throw uploadError;
        }
      } else {
        setBusyLabel("Publicando tu recuerdo…");
        const { error: insertError } = await client().from("messages").insert({
          event_id: event.id,
          guest_name: guestName.trim() || null,
          content: content.trim() || null,
          photo_path: null,
        });
        if (insertError) throw insertError;
      }
      setSent(true);
      setContent(""); setGuestName(""); setPhoto(null);
    } catch (submitError) {
      setError(messageOf(submitError));
    } finally {
      setBusy(false);
      setBusyLabel("");
    }
  }
  if (loading) return <PublicShell><p>Cargando invitación…</p></PublicShell>;
  if (!event) return <PublicShell><h1>No encontramos este evento</h1><p className="muted">{error || "Revisá que el enlace sea correcto."}</p></PublicShell>;
  return <PublicShell>
    <div className="guest-heading"><span className="celebration-mark">✳</span><p className="eyebrow">ESTÁS INVITADO A COMPARTIR</p><h1>{event.title}</h1>{event.description && <p className="muted">{event.description}</p>}<p className="guest-date">{dateLabel(event.event_date)}</p></div>
    {!event.is_open ? <div className="notice">La recepción de mensajes para este evento está cerrada. ¡Gracias por acompañarnos!</div> : sent ? <div className="thanks-card"><span>♥</span><h2>¡Gracias por compartir!</h2><p className="muted">Tu recuerdo ya está publicado en la pantalla del evento.</p><button className="button quiet" onClick={() => setSent(false)}>Enviar otro recuerdo</button></div> : (
      <form className="guest-form panel stack" onSubmit={submit}>
        <label>Tu nombre <span className="muted">(opcional)</span><input maxLength={80} value={guestName} onChange={(e) => setGuestName(e.target.value)} placeholder="¿Cómo te llamás?" /></label>
        <label>Dejá un mensaje<textarea maxLength={1000} rows={5} value={content} onChange={(e) => setContent(e.target.value)} placeholder="Escribí un deseo, una anécdota o unas palabras…" /></label>
        <div className="upload-field">
          <p className="upload-title">Sumá una foto <span>OPCIONAL</span></p>
          <p className="upload-hint">JPG, PNG o WebP. Las fotos grandes se optimizan automáticamente.</p>
          <input className="visually-hidden-file" id="guest-photo" type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
          <label className="photo-picker-button" htmlFor="guest-photo"><span aria-hidden="true">📷</span>{photo ? "Elegir otra foto" : "Elegir una foto para compartir"}</label>
          {photo ? <p className="file-name" aria-live="polite">Foto lista: {photo.name}</p> : <p className="upload-help">Después, tocá “Enviar mi recuerdo” para compartirla.</p>}
        </div>
        {error && <p className="notice error" role="alert">{error}</p>}
        <button className="button primary wide" disabled={busy}>{busy ? busyLabel : "Enviar mi recuerdo ↗"}</button>
        <p className="privacy-note">Tu recuerdo aparecerá automáticamente en pantalla. No compartas información sensible.</p>
      </form>
    )}
  </PublicShell>;
}

function LivePage() {
  const { publicId = "" } = useParams();
  const [event, setEvent] = useState<GuestEvent | null>(null);
  const [messages, setMessages] = useState<MessageRecord[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [galleryCapacity, setGalleryCapacity] = useState(() => photoGalleryCapacityFor(window.innerWidth));
  const [rotationIndex, setRotationIndex] = useState(0);
  const [singlePhotoSlide, setSinglePhotoSlide] = useState<{ photo: MessageRecord & { photo_path: string }; url: string; cycle: number } | null>(null);
  const [singlePhotoLoadFailed, setSinglePhotoLoadFailed] = useState(false);
  const [singlePhotoLeaving, setSinglePhotoLeaving] = useState(false);
  const singlePhotoCycle = useRef(0);
  async function load() {
    const { data: eventData, error: eventError } = await client().rpc("get_public_event", { p_public_id: publicId }).maybeSingle();
    if (eventError) { setError(eventError.message); setLoading(false); return; }
    if (!eventData) { setEvent(null); setMessages([]); setLoading(false); return; }
    setEvent(eventData as GuestEvent);
    const { data, error: messageError } = await client().rpc("get_approved_messages", { p_public_id: publicId });
    if (messageError) setError(messageError.message);
    else { setError(""); setMessages(data as MessageRecord[]); }
    setLoading(false);
  }
  useEffect(() => { void load(); }, [publicId]);
  useEffect(() => {
    const pollInterval = event?.live_theme === "purple" || event?.live_theme === "magazine" ? 15000 : 5000;
    const timer = window.setInterval(() => { void load(); }, pollInterval);
    return () => window.clearInterval(timer);
  }, [publicId, event?.live_theme]);
  useEffect(() => {
    const updateCapacity = () => setGalleryCapacity(photoGalleryCapacityFor(window.innerWidth));
    window.addEventListener("resize", updateCapacity);
    return () => window.removeEventListener("resize", updateCapacity);
  }, []);
  const approvedPhotos = messages.filter(
    (message): message is MessageRecord & { photo_path: string } => message.status === "approved" && Boolean(message.photo_path),
  );
  const photoSignature = approvedPhotos.map((photo) => `${photo.id}:${photo.photo_path}`).join("|");
  const isSinglePhotoTheme = event?.live_theme === "purple" || event?.live_theme === "magazine";
  const rotationInterval = event?.slideshow_interval ?? 8;
  useEffect(() => { setRotationIndex(0); }, [photoSignature, galleryCapacity, isSinglePhotoTheme]);
  useEffect(() => {
    if (isSinglePhotoTheme || approvedPhotos.length <= 1) return;
    const timer = window.setInterval(() => setRotationIndex((current) => (current + 1) % approvedPhotos.length), rotationInterval * 1000);
    return () => window.clearInterval(timer);
  }, [approvedPhotos.length, isSinglePhotoTheme, rotationInterval]);
  useEffect(() => {
    if (!isSinglePhotoTheme || approvedPhotos.length === 0) {
      setSinglePhotoSlide(null);
      setSinglePhotoLoadFailed(false);
      setSinglePhotoLeaving(false);
      return;
    }

    let active = true;
    let hasDisplayedPhoto = false;
    let timer: number | undefined;
    const imageUrlCache = new Map<string, { url: string; expiresAt: number }>();

    async function getPreloadedUrl(photo: MessageRecord & { photo_path: string }) {
      const cached = imageUrlCache.get(photo.photo_path);
      if (cached && cached.expiresAt > Date.now()) return cached.url;

      const { data, error: invokeError } = await client().functions.invoke<{ signedUrl: string }>(
        "event-photo-url",
        { body: { public_id: publicId, photo_path: photo.photo_path } },
      );
      if (invokeError) throw invokeError;
      if (!data?.signedUrl) throw new Error("La función de fotos no devolvió una URL firmada.");

      await preloadImage(data.signedUrl);
      imageUrlCache.set(photo.photo_path, { url: data.signedUrl, expiresAt: Date.now() + 50 * 60 * 1000 });
      return data.signedUrl;
    }

    function present(photo: MessageRecord & { photo_path: string }, url: string, index: number) {
      if (!active) return;
      hasDisplayedPhoto = true;
      setRotationIndex(index);
      setSinglePhotoLoadFailed(false);
      setSinglePhotoLeaving(false);
      setSinglePhotoSlide({ photo, url, cycle: ++singlePhotoCycle.current });
      timer = window.setTimeout(() => { void showNext((index + 1) % approvedPhotos.length); }, 8000);
    }

    async function showNext(startIndex: number) {
      for (let offset = 0; offset < approvedPhotos.length; offset += 1) {
        if (!active) return;
        const nextIndex = (startIndex + offset) % approvedPhotos.length;
        const photo = approvedPhotos[nextIndex];
        try {
          const url = await getPreloadedUrl(photo);
          if (!active) return;
          if (hasDisplayedPhoto) {
            setSinglePhotoLeaving(true);
            const flipDuration = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 700;
            timer = window.setTimeout(() => present(photo, url, nextIndex), flipDuration);
          } else {
            present(photo, url, nextIndex);
          }
          return;
        } catch (loadError) {
          console.warn(`Se omitió la foto aprobada ${photo.id} porque no se pudo precargar.`, loadError);
        }
      }

      if (!active) return;
      setSinglePhotoSlide(null);
      setSinglePhotoLoadFailed(true);
      setSinglePhotoLeaving(false);
      timer = window.setTimeout(() => { void showNext(0); }, 15000);
    }

    setSinglePhotoSlide(null);
    setSinglePhotoLoadFailed(false);
    setSinglePhotoLeaving(false);
    void showNext(0);
    return () => {
      active = false;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [isSinglePhotoTheme, photoSignature, publicId]);
  const visiblePhotos = Array.from(
    { length: Math.min(galleryCapacity, approvedPhotos.length) },
    (_, index) => approvedPhotos[(rotationIndex + index) % approvedPhotos.length],
  );
  const galleryClass = galleryCapacity === 3 ? "photo-gallery-mobile" : galleryCapacity === 4 ? "photo-gallery-tablet" : "photo-gallery-desktop";
  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (typeof document.documentElement.requestFullscreen === "function") {
        await document.documentElement.requestFullscreen();
      } else {
        setError("Este navegador no permite activar la pantalla completa.");
      }
    } catch {
      setError("No se pudo activar la pantalla completa. Probá con otro navegador.");
    }
  }

  if (isSinglePhotoTheme) {
    const commentLength = singlePhotoSlide?.photo.content?.length ?? 0;
    const commentSize = commentLength > 160 ? "2.2vmax" : commentLength > 70 ? "3vmax" : "4.5vmax";
    const magazineEventTitle = event?.title?.trim() ?? "";
    const magazineEventSubtitle = event?.description?.trim() || "Mis XV años";
    if (event?.live_theme === "magazine") {
      return <main className="magazine-screen" onClick={() => void toggleFullscreen()}>
        <div className={`magazine-book${singlePhotoLeaving ? " is-turning" : ""}`} aria-live="polite">
          <figure className="magazine-cover">
            {singlePhotoSlide && <img
              src={singlePhotoSlide.url}
              alt={singlePhotoSlide.photo.guest_name ? `Foto compartida por ${singlePhotoSlide.photo.guest_name}` : "Foto compartida"}
            />}
            <h1
              key={magazineEventTitle}
              className="magazine-event-title"
              style={{
                fontSize: magazineEventTitle.length > 30
                  ? "10vmin"
                  : magazineEventTitle.length > 18
                    ? "14vmin"
                    : undefined,
              }}
            >
              {magazineEventTitle}
            </h1>
            <p className="magazine-event-subtitle">{magazineEventSubtitle}</p>
          </figure>
          <section className="magazine-page">
            <div className="magazine-copy">
              {singlePhotoSlide ? <>
                <blockquote style={{ fontSize: `clamp(24px, ${commentLength > 300 ? "1.8vmin" : commentLength > 160 ? "2.5vmin" : commentSize}, 90px)` }}>{singlePhotoSlide.photo.content ?? ""}</blockquote>
                <p className="magazine-name">{singlePhotoSlide.photo.guest_name ?? ""}</p>
              </> : <p className="magazine-empty" role="status">
                {approvedPhotos.length === 0 ? "Subí tu foto y salí en la tapa" : singlePhotoLoadFailed ? "No se pudo cargar ninguna foto. Reintentando…" : "Cargando foto…"}
              </p>}
            </div>
            {event && <aside className="magazine-qr">
              <InviteQr publicId={event.public_id} size={180} />
              <div><strong>Salí en la tapa</strong><span>Apuntá la cámara del celular al QR y tocá el enlace para subir tu foto y saludo.</span></div>
            </aside>}
          </section>
        </div>
        {error && <p className="magazine-error" role="alert">{error}</p>}
      </main>;
    }

    return <main className="purple-screen live-theme-purple" onClick={() => void toggleFullscreen()}>
      <div className="purple-background" aria-hidden="true" style={singlePhotoSlide ? { backgroundImage: `url("${singlePhotoSlide.url}")` } : undefined} />
      <h1 className="purple-event-title">{event?.title ?? ""}</h1>
      <section className="purple-content" aria-live="polite">
        {singlePhotoSlide ? <div className={`purple-stage${singlePhotoLeaving ? " sale" : ""}`} key={singlePhotoSlide.cycle}>
          <figure className="purple-print">
            <img
              src={singlePhotoSlide.url}
              alt={singlePhotoSlide.photo.guest_name ? `Foto compartida por ${singlePhotoSlide.photo.guest_name}` : "Foto compartida"}
            />
          </figure>
          <div className="purple-copy">
            <blockquote style={{ fontSize: `clamp(20px, ${commentSize}, 96px)` }}>{singlePhotoSlide.photo.content ?? ""}</blockquote>
            <p className="purple-name">{singlePhotoSlide.photo.guest_name ?? ""}</p>
          </div>
        </div> : <p className="purple-empty" role="status">
          {approvedPhotos.length === 0 ? "Sube tu foto y aparecerá aquí" : singlePhotoLoadFailed ? "No se pudo cargar ninguna foto. Reintentando…" : "Cargando foto…"}
        </p>}
      </section>
      {error && <p className="purple-error" role="alert">{error}</p>}
      {event && <aside className="purple-qr">
        <InviteQr publicId={event.public_id} size={200} />
        <strong>Sube tu foto</strong>
      </aside>}
      {singlePhotoSlide && <div className="purple-progress" key={singlePhotoSlide.cycle} />}
    </main>;
  }

  return <main className={`photo-screen live-theme-${event?.live_theme ?? "neon"}`}>
    <header className="photo-header">
      <div className="photo-brand">fefo_dj<span>_</span></div>
      <div className="photo-event-name"><span>GALERÍA DEL EVENTO</span><strong>{event?.title ?? ""}</strong></div>
    </header>
    <section className="photo-main">
      <div className="photo-content">
        <div className="photo-heading">
          <div><h1>Fotos de todos</h1><p>Escaneá el QR, compartí la tuya y mirá las que van llegando.</p></div>
          <div className="photo-live">Actualizando en vivo</div>
        </div>
        {error && <p className="notice error" role="alert">{error}</p>}
        {visiblePhotos.length > 0 ? <section className={`photo-gallery ${galleryClass} photo-gallery-count-${visiblePhotos.length}`} aria-label="Fotos aprobadas">
          {visiblePhotos.map((photo) => <article className="photo-card" key={photo.id}>
            <PhotoDisplay
              path={photo.photo_path}
              publicId={publicId}
              alt={photo.guest_name ? `Foto compartida por ${photo.guest_name}` : "Foto compartida"}
              className="gallery-photo"
            />
            <div className="photo-meta">
              {photo.guest_name && <div className="photo-name">{photo.guest_name}</div>}
              {photo.content && <div className="photo-message">{photo.content}</div>}
            </div>
          </article>)}
        </section> : <div className="photo-empty">{loading ? "Cargando fotos…" : event ? "Todavía no hay fotos aprobadas." : "No encontramos este evento."}</div>}
      </div>
      <aside className="photo-sidebar">
        {event && <section className="photo-qr-panel">
          <h2>Sumá tu foto</h2>
          <p>Escaneá el código con la cámara del celular y compartí tu momento.</p>
          <div className="photo-qr"><InviteQr publicId={event.public_id} size={164} /></div>
          <div className="photo-qr-label">ESCANEÁ Y COMPARTÍ</div>
          <div className="photo-qr-url">{window.location.origin}/join/{event.public_id}</div>
        </section>}
        <div className="photo-hint">Las fotos aprobadas aparecen primero las más recientes. La galería va cambiando sola para que todos tengan su momento.</div>
      </aside>
    </section>
    <footer className="photo-footer"><span>fefo_dj_</span><span>{approvedPhotos.length} fotos aprobadas · de más nuevas a más antiguas</span></footer>
  </main>;
}

function PhotoDisplay({ path, publicId, alt, className }: { path: string; publicId: string; alt: string; className: string }) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    async function refreshUrl() {
      const { data, error: invokeError } = await client().functions.invoke<{ signedUrl: string }>("event-photo-url", { body: { public_id: publicId, photo_path: path } });
      if (!active) return;
      if (invokeError) setError(invokeError.message);
      else if (data?.signedUrl) { setUrl(data.signedUrl); setError(""); }
      else setError("La función de fotos no devolvió una URL firmada.");
    }
    void refreshUrl();
    const timer = window.setInterval(() => { void refreshUrl(); }, 50 * 60 * 1000);
    return () => { active = false; window.clearInterval(timer); };
  }, [path, publicId]);
  if (error) return <span className="photo-error">No se pudo cargar la foto: {error}</span>;
  if (!url) return <span className="photo-loading">Cargando foto…</span>;
  return <a href={url} target="_blank" rel="noreferrer"><img className={className} src={url} alt={alt} /></a>;
}

function AppFrame({ children, onSignOut }: { children: React.ReactNode; onSignOut?: () => void }) {
  const [email, setEmail] = useState("");
  useEffect(() => { void client().auth.getUser().then(({ data }) => setEmail(data.user?.email ?? "")); }, []);
  return <div className="app-shell"><aside className="sidebar"><Link to="/dashboard" className="brand">fefo_dj<span>_</span></Link><div className="sidebar-label">ESPACIO DE TRABAJO</div><Link className="nav-link" to="/dashboard"><span>▦</span>Mis eventos</Link><div className="sidebar-bottom"><div className="account-avatar">{email.slice(0, 1).toUpperCase() || "E"}</div><div className="account-info"><strong>{email || "Tu cuenta"}</strong><span>Organizador</span></div><button className="icon-button" aria-label="Cerrar sesión" onClick={onSignOut}>↗</button></div></aside><main className="app-main"><div className="mobile-header"><Link to="/dashboard" className="brand">fefo_dj<span>_</span></Link>{onSignOut && <button className="text-button" onClick={onSignOut}>Salir</button>}</div><div className="content-wrap">{children}</div></main></div>;
}

function PublicShell({ children }: { children: React.ReactNode }) {
  return <main className="public-shell"><Link to="/" className="brand">fefo_dj<span>_</span></Link><div className="public-content">{children}</div><p className="public-footer">Momentos que merecen quedarse. <strong>fefo_dj_</strong></p></main>;
}

function NotFound() {
  const navigate = useNavigate();
  return <PublicShell><h1>No encontramos esta página</h1><button className="button primary" onClick={() => navigate("/")}>Volver al inicio</button></PublicShell>;
}
