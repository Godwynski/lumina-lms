import { NextResponse } from "next/server";
import JSZip from "jszip";
import { withAuthApi } from "@/lib/api-utils";
import { fetchAll } from "@/lib/fetch-all";
import { fetchImage } from "@/lib/fetch-image";
import { logAuditActivity } from "@/lib/audit";

export const maxDuration = 60;

export const GET = withAuthApi(async (req, { supabase, user }) => {
  try {
    const includeManifest = new URL(req.url).searchParams.get("include") === "manifest";
    const books = await fetchAll((from, to) => supabase
      .from("books")
      .select("id, title, cover_url, isbn")
      .not("cover_url", "is", null)
      .order("id")
      .range(from, to), "Failed to fetch book covers for export");
    const booksWithCovers = books.filter((book) => book.cover_url?.startsWith("http"));

    if (booksWithCovers.length === 0 && !includeManifest) {
      return NextResponse.json({ error: "No book covers found to export" }, { status: 404 });
    }

    const zip = new JSZip();
    const folder = zip.folder("book-covers");
    const filenames = new Map<string, string>();

    let added = 0;
    const addCover = async (book: (typeof booksWithCovers)[number], index: number) => {
      try {
        const { buffer, contentType } = await fetchImage(book.cover_url!);

        const safeName = (book.isbn?.trim() || book.title.toLowerCase().trim()).replace(/[^a-z0-9]+/gi, "-") || "cover";

        const ext = contentType.includes("png") ? "png" : /jpe?g/.test(contentType) ? "jpg" : "webp";
        // The index keeps names unique (two editions can share a title, a bad import can share an ISBN).
        const name = `${safeName}-${index + 1}.${ext}`;
        folder?.file(name, buffer);
        if (includeManifest) filenames.set(book.id, `book-covers/${name}`);
        added++;
      } catch (err) {
        console.error(`Failed to download cover for book "${book.title}":`, err);
      }
    };

    // At most 10 downloads at a time, so a big catalog doesn't open hundreds of connections at once.
    // Slow image hosts must not use up maxDuration: after 40 s the rest counts as failed and the file is still sent.
    const stopAt = Date.now() + 40_000;
    let next = 0;
    await Promise.all(
      Array.from({ length: Math.min(10, booksWithCovers.length) }, async () => {
        while (next < booksWithCovers.length && Date.now() < stopAt) {
          const index = next++;
          await addCover(booksWithCovers[index], index);
        }
      })
    );

    if (added === 0 && !includeManifest) {
      return NextResponse.json({ error: "No cover could be downloaded. Please try again." }, { status: 502 });
    }
    const failed = booksWithCovers.length - added;
    if (includeManifest) zip.file("cover-index.json", JSON.stringify(Object.fromEntries(filenames)));
    await logAuditActivity(user.id, "system", null, "export_covers", `Exported ${added} book covers`, { rows: added, failed });
    // Streamed: a whole-catalog archive is larger than one buffered response may be.
    return new Response(await zip.generateAsync({ type: "blob" }).then((blob) => blob.stream()), {
      headers: {
        "X-Covers-Failed": String(failed),
        "Content-Type": "application/zip",
        "Content-Disposition": 'attachment; filename="lumina_book_covers.zip"',
        "Cache-Control": "no-store",
      },
    });
  } catch (err: unknown) {
    console.error("Failed to generate covers ZIP:", err);
    return NextResponse.json({ error: "Failed to export book covers" }, { status: 500 });
  }
}, { allowedRoles: ["super_admin", "librarian", "library_staff"], allowedPermissions: ["manage_inventory"] });
