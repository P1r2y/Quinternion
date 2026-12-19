# Map integration

[中文 HTML 地图编写规范](maps.zh-CN.md)

## Offline HTML terrain (Windows and Android 1.0.0 Beta)

Choose **Maps → Import** and select a UTF-8 `.html` or `.htm` file up to 12 MiB. Only the following inert JSON block is read. No scripts run in the editor. External assets and arbitrary WebGL pages are not loaded. Keep the original HTML separately if it also has a standalone viewer.

```html
<!doctype html>
<title>Island</title>
<script type="application/json" id="quinternion-map">
{"version":1,"width":600,"height":400,"sea":"#255277","kmPerUnit":0.25,
 "layers":[{"name":"Island","heights":[[0,0,0],[0,80,0],[0,0,0]]}]}
</script>
```

Use exactly one block with those two quoted attributes. The origin is the top left, X runs right, Y runs down and Z runs up. A layer can supply a rectangular height grid or an array of `vertices` in `[x,y,z,"#RRGGBB"]` form and flat zero-based `triangles` indices. The complete limits, mesh example and compact binary layout are in the [authoring guide](maps.zh-CN.md). See the [codec](../Shared/terrain-format.js) for the canonical representation.

Drag to orbit in **3D** and pan in **2D**. Shift-drag or use two fingers to pan in 3D. Use the wheel or pinch to zoom. **Layers** controls visibility and contours. **Pin** works in both modes. Each device imports the map locally. Identical normalized terrain matches shared pins. A JSON backup includes the terrain and pins.

Optional [appearance data](maps.zh-CN.md#可选的光照与地貌细节) adds lighting, island cliffs, rivers and seabed contours. Reimporting an enhanced file with unchanged geometry and layer definitions preserves the map ID, name and pins.

## Image maps

New workspaces have no maps. In **Maps**, choose **Import** to add a PNG, JPEG, WebP, or SVG file. Use **Pin** to mark a location.

## Import from an adapter

For either format, after the app has loaded pass a browser `File` to the same importer used by the file picker.

```js
const file = input.files[0]
if (file) {
  const mapId = await window.Maps.importFile(file)
}
```

The promise returns the local map ID. Catch a rejected promise to display an import error. Image files are limited to 20 MiB. Raster images become WebP with a maximum long edge of 2,400 pixels. SVG stays an image.

## Coordinates and sync

Pin coordinates use stored image pixels from the top left. Zoom and pan affect only the view.

The image stays local. Pins sync when collaborators have matching stored image data. Renaming a map preserves the match. If pins are missing, import the same source file on both devices.

See [image handling](../Shared/core.js), [the map view](../Shared/maps.js), and [pin matching](../Shared/team-model.js).
