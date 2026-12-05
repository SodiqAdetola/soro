// pack-download-url Edge Function entry point (T076). Wires the handler to Postgres and Storage
// with the service role, which only this function holds (it never reaches the device). The JWT
// is verified by the Edge runtime before this runs (`verify_jwt`, the default).
import { createClient } from '@supabase/supabase-js';
import { createPackDownloadUrl } from './handler.ts';

const admin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false } },
);

Deno.serve(
  createPackDownloadUrl({
    async findPack(packId, packVersion) {
      const { data, error } = await admin
        .from('packs')
        .select('storage_path')
        .eq('pack_id', packId)
        .eq('pack_version', packVersion)
        .maybeSingle();
      if (error) throw error;
      return data ? { storagePath: data.storage_path as string } : null;
    },
    async findOutline(courseId, courseVersion) {
      const { data, error } = await admin
        .from('course_outlines')
        .select('storage_path')
        .eq('course_id', courseId)
        .eq('course_version', courseVersion)
        .maybeSingle();
      if (error) throw error;
      return data ? { storagePath: data.storage_path as string } : null;
    },
    async signUrls(paths, ttlSeconds) {
      const { data, error } = await admin.storage.from('packs').createSignedUrls(paths, ttlSeconds);
      if (error) throw error;
      return paths.map((p) => {
        const hit = data.find((d) => d.path === p);
        if (!hit?.signedUrl) throw new Error('object missing');
        return hit.signedUrl;
      });
    },
  }),
);
