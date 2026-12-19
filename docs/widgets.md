# Quinternion · Inline widgets

1.0.0 Beta · Controls, formulas, and plots

## Try a slider

Paste the whole block into a chapter and switch to preview. Set the time to 3 hours for a result of 15 km.

~~~quinternion
<label>Time <input type="range" name="hours" min="0" max="12" step="0.5" value="2" data-unit="h"></label>
<p>Distance <output data-expr="hours*5" data-unit="km"></output></p>
<button>Reset</button>
~~~

Each widget keeps its own values. To save a default, edit `value`, `checked`, or `selected` in the source.

## Inline formulas

Place a short widget inside a paragraph. Use a fenced block for longer examples.

<widget>Radius <input type="number" name="r" min="0" value="4"> Area <output data-expr="pi*r^2" data-digits="2"></output></widget>

Use `*` for multiplication, `^` for powers, and `if(test,a,b)` for conditions. Named outputs are available to later formulas.

## Link controls

Use `grid`, `row`, or `compact` for layout. A switch returns 1 or 0. Hidden fields keep their values.

~~~quinternion
<section data-layout="grid">
  <label>Scene <input type="text" name="scene" placeholder="Title"></label>
  <label>Pages <input type="number" name="pages" value="3"></label>
  <label>Words per page <select name="rate" data-ui="segments">
    <option value="250">250</option><option value="300">300</option>
  </select></label>
</section>
<label><input type="checkbox" name="extra" data-ui="switch"> Add 10%</label>
<p data-show="extra">Includes a revision allowance.</p>
<p><output data-text="scene"></output> <output data-expr="round(pages*rate*(1+extra/10))" data-unit="words"></output></p>
<button data-set="pages" data-value="pages+1">Add a page</button>
<button>Reset</button>
~~~

## Plot a function

The horizontal variable is `x`. Set numeric axis bounds or leave the vertical range automatic.

~~~quinternion
<label>Slope <input type="range" name="a" min="-2" max="2" step="0.1" value="1"></label>
<canvas data-plot="a*x" data-xmin="-5" data-xmax="5" data-ymin="-10" data-ymax="10"></canvas>
~~~

Widgets accept declarative controls and arithmetic. Scripts, event handlers, styles, file access, and network requests are disabled.
