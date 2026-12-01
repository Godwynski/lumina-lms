import { NextResponse } from "next/server";
import JSZip from "jszip";
import { withAuthApi } from "@/lib/api-utils";
import { fetchImage } from "@/lib/fetch-image";
import { logAuditActivity } from "@/lib/audit";

const PAGE_SIZE = 1000; // PostgREST returns at most 1,000 rows per request

export const GET = withAuthApi(async (_req, { supabase, user }) => {
  try {
    // Fetch all books that have cover URLs
    const books: { title: string; cover_url: string | null; isbn: string | null }[] = [];
    for (let from = 0; ; from += PAGE_SIZE) {
      const { data, error } = await supabase
        .from("books")
        .select("title, cover_url, isbn")
        .not("cover_url", "is", null)
        .order("id")
        .range(from, from + PAGE_SIZE - 1);
      if (error) {
        console.error("Failed to fetch book covers for export:", error);
        return NextResponse.json({ error: "Failed to export book covers" }, { status: 500 });
      }
      books.push(...(data ?? []));
      if ((data ?? []).length < PAGE_SIZE) break;
    }

    const booksWithCovers = books.filter(b => b.cover_url && b.cover_url.startsWith("http"));

    if (booksWithCovers.length === 0) {
      return NextResponse.json({ error: "No book covers found to export" }, { status: 404 });
    }

    const zip = new JSZip();
    const folder = zip.folder("book-covers");

    // Download images and add to zip
    const addCover = async (book: (typeof booksWithCovers)[number], index: number) => {
      try {
        const { buffer, contentType } = await fetchImage(book.cover_url!);

        // Build a safe filename using ISBN or title
        let safeName = book.isbn 
          ? book.isbn.trim() 
          : book.title.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-");
          
        if (!safeName) {
          safeName = `cover-${index + 1}`;
        }

        // Get extension from the content type
        let ext = "webp";
        if (contentType.includes("png")) ext = "png";
        else if (contentType.includes("jpeg") || contentType.includes("jpg")) ext = "jpg";
        
        // The index keeps names unique (two editions can share a title, a bad import can share an ISBN).
        folder?.file(`${safeName}-${index + 1}.${ext}`, buffer);
      } catch (err) {
        console.error(`Failed to download cover for book "${book.title}":`, err);
      }
    };

    // At most 10 downloads at a time, so a big catalog doesn't open hundreds of connections at once.
    let next = 0;
    await Promise.all(
      Array.from({ length: Math.min(10, booksWithCovers.length) }, async () => {
        while (next < booksWithCovers.length) {
          const index = next++;
          await addCover(booksWithCovers[index], index);
        }
      })
    );

    const zipBuffer = await zip.generateAsync({ type: "uint8array" });

    await logAuditActivity(user.id, "system", null, "export_covers", `Exported ${booksWithCovers.length} book covers`, { rows: booksWithCovers.length });
    return new Response(zipBuffer as unknown as BodyInit, {
      headers: {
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
