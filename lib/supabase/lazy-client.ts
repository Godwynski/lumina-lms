let download: Promise<typeof import("./client")> | undefined;

/** The browser Supabase client, downloaded when first needed instead of with every page. */
export async function loadClient() {
  // Shared by everything that asks at once; a failed download is tried again next time.
  download ??= import("./client").catch((error) => {
    download = undefined;
    throw error;
  });
  return (await download).createClient();
}
