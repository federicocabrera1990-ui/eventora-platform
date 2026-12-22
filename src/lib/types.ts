import { supabase as clientRef } from "./supabase";

export type LiveTheme = "neon" | "elegant" | "fiesta" | "purple" | "magazine";
export type SlideshowInterval = 5 | 8 | 12 | 15;

export type EventRecord = {
  id: string;
  public_id: string;
  owner_id: string;
  title: string;
  description: string | null;
  event_date: string | null;
  is_open: boolean;
  live_theme: LiveTheme;
  slideshow_interval: SlideshowInterval;
  created_at: string;
};

export type GuestEvent = Pick<
  EventRecord,
  "id" | "public_id" | "title" | "description" | "event_date" | "is_open" | "live_theme" | "slideshow_interval"
>;

export type MessageRecord = {
  id: string;
  event_id: string;
  guest_name: string | null;
  content: string | null;
  photo_path: string | null;
  status: "pending" | "approved";
  created_at: string;
};

export function requireClient() {
  if (!clientRef) throw new Error("Supabase no está configurado.");
  return clientRef;
}
