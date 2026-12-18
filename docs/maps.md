# Map integration

New workspaces have no maps. In **Maps**, choose **Import** to add a PNG, JPEG, WebP, or SVG file. Use **Pin** to mark a location.

## Import from an adapter

After the app has loaded, pass a browser `File` to the same importer used by the file picker.

```js
const file = input.files[0]
if (file) {
  const mapId = await window.Maps.importFile(file)
}
```

The promise returns the local map ID. Catch a rejected promise to display an import error. Files are limited to 20 MiB. Raster images become WebP with a maximum long edge of 2,400 pixels. SVG stays an image.

## Coordinates and sync

Pin coordinates use stored image pixels from the top left. Zoom and pan affect only the view.

The image stays local. Pins sync when collaborators have matching stored image data. Renaming a map preserves the match. If pins are missing, import the same source file on both devices.

See [image handling](../Shared/core.js), [the map view](../Shared/maps.js), and [pin matching](../Shared/team-model.js).
