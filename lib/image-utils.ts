/**
 * Checks a user-picked file before it is read or uploaded. Returns an error message, or null when the
 * file is acceptable. allowedTypes lists exact MIME types; omit it to accept any image/* file.
 */
export function validateImageFile(
  file: File,
  { maxMB, allowedTypes }: { maxMB: number; allowedTypes?: readonly string[] },
): string | null {
  const typeOk = allowedTypes ? allowedTypes.includes(file.type) : file.type.startsWith("image/");
  if (!typeOk) {
    return allowedTypes
      ? `Unsupported file type. Use ${allowedTypes.join(", ")}.`
      : "Please upload an image file.";
  }
  if (file.size > maxMB * 1024 * 1024) {
    return `File is too large. The maximum size is ${maxMB} MB.`;
  }
  return null;
}
/**
 * True when the file's first bytes are a real JPEG, PNG, GIF, WebP, BMP or AVIF image, whatever its name
 * or reported type says. Stops a renamed text/PDF file from opening a blank cropper.
 */
export async function hasImageSignature(file: Blob): Promise<boolean> {
  const b = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const ascii = (from: number, to: number) => String.fromCharCode(...b.slice(from, to));
  if (b.length < 4) return false;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return true; // JPEG
  if (b[0] === 0x89 && ascii(1, 4) === "PNG") return true; // PNG
  if (ascii(0, 4) === "GIF8") return true; // GIF
  if (ascii(0, 2) === "BM") return true; // BMP
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return true; // WebP
  return ascii(4, 8) === "ftyp" && /^avi[fs]$/.test(ascii(8, 12)); // AVIF
}

/**
 * Options for image compression
 */
interface CompressOptions {
  maxDimension?: number;
  quality?: number;
  type?: "image/webp" | "image/jpeg" | "image/png";
  cropToSquare?: boolean;
  maxMB?: number;
}

/**
 * Compresses an image file using HTML5 Canvas and returns a Blob.
 * This runs in the browser.
 */
export async function compressImage(
  file: File,
  options: CompressOptions = {}
): Promise<Blob> {
  const {
    maxDimension = 1200,
    quality = 0.8,
    type = "image/webp",
    cropToSquare = false,
    maxMB = 20,
  } = options;

  // Basic size check to prevent browser freeze
  if (file.size > maxMB * 1024 * 1024) {
    throw new Error(`File is too large to process. Max size is ${maxMB}MB.`);
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        let width = img.width;
        let height = img.height;
        let sx = 0;
        let sy = 0;
        let sWidth = width;
        let sHeight = height;

        if (cropToSquare) {
          const size = Math.min(width, height);
          sx = (width - size) / 2;
          sy = (height - size) / 2;
          sWidth = size;
          sHeight = size;
          width = maxDimension;
          height = maxDimension;
        } else {
          // Maintain aspect ratio
          if (width > height) {
            if (width > maxDimension) {
              height *= maxDimension / width;
              width = maxDimension;
            }
          } else {
            if (height > maxDimension) {
              width *= maxDimension / height;
              height = maxDimension;
            }
          }
        }

        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");

        if (!ctx) {
          reject(new Error("Failed to get canvas context"));
          return;
        }

        // Use high-quality scaling
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";

        ctx.drawImage(img, sx, sy, sWidth, sHeight, 0, 0, width, height);

        canvas.toBlob(
          (blob) => {
            if (blob) {
              resolve(blob);
            } else {
              reject(new Error("Failed to compress image (blob null)"));
            }
          },
          type,
          quality
        );
      };
      img.onerror = () => reject(new Error("Failed to load image into memory"));
      img.src = e.target?.result as string;
    };
    reader.onerror = () => reject(new Error("Failed to read file"));
    reader.readAsDataURL(file);
  });
}

/**
 * Utility to crop and resize an image using canvas.
 */
export async function getCroppedImg(
  imageSrc: string,
  pixelCrop: { x: number; y: number; width: number; height: number },
  targetSize = 400
): Promise<Blob> {
  const image = await createImage(imageSrc);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');

  if (!ctx) {
    throw new Error('No 2d context');
  }

  // Set canvas size to the target size (e.g., 400x400) for automatic resizing
  canvas.width = targetSize;
  canvas.height = targetSize;

  // Draw the cropped portion of the image onto the canvas, scaled to the target size
  ctx.drawImage(
    image,
    pixelCrop.x,
    pixelCrop.y,
    pixelCrop.width,
    pixelCrop.height,
    0,
    0,
    targetSize,
    targetSize
  );

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Canvas is empty'));
        return;
      }
      resolve(blob);
    }, 'image/jpeg', 0.85); // Compress slightly to drop size further
  });
}

function createImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.addEventListener('load', () => resolve(image));
    image.addEventListener('error', (error) => reject(error));
    image.setAttribute('crossOrigin', 'anonymous');
    image.src = url;
  });
}

