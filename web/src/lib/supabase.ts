import { createClient } from "@supabase/supabase-js";

/**
 * The Supabase project that holds synced libraries (see supabase/schema.sql). The publishable key is meant to ship
 * inside apps: Row Level Security only lets a signed-in person read and write their own row. A build can point at
 * another project with VITE_SUPABASE_URL and VITE_SUPABASE_KEY.
 */
const url = import.meta.env.VITE_SUPABASE_URL || "https://vdtikyyzdzsubchhtuox.supabase.co";
const key = import.meta.env.VITE_SUPABASE_KEY || "sb_publishable_-2EUqAN800Yxk7STIo6Xqg_Zv6OOvMI";

export const supabase = createClient(url, key, {
  auth: {
    // Signed in once per device; the session renews itself.
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
    storageKey: "musike:auth",
  },
});
