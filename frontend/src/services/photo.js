// Makes a photo from the camera small enough to send with a poor connection.
const MAX_SIDE = 1280; // pixels
const QUALITY = 0.7;

// Returns the picture as base64 text. Drawing it again also removes the place and time that a camera hides in a photo.
export async function shrinkPhoto(file) {
  const picture = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(picture.width, picture.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(picture.width * scale);
  canvas.height = Math.round(picture.height * scale);
  canvas.getContext("2d").drawImage(picture, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", QUALITY).split(",")[1];
}
