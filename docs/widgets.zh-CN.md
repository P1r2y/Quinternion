# Quinternion · 内联组件

1.0.0 Beta · 控件、公式与曲线

## 第一个滑杆

复制整个示例，粘贴到正文，点击「渲染」。把时间调到 3 小时，路程会变成 15 公里。

~~~quinternion
<label>时间 <input name="时间" type="range" min="0" max="12" step="0.5" value="2" data-unit="小时"></label>
<p>路程 <output data-expr="时间*5" data-unit="公里"></output></p>
<button>复位</button>
~~~

试算值只在当前组件内生效。修改源码里的 `value`、`checked` 或 `selected` 可以改变默认值。

## 行内公式

短组件可放在段落里，较长的组件建议独立成块。

<widget>半径 <input name="r" type="number" min="0" step="0.1" value="4">　面积 <output data-expr="pi*r^2" data-digits="2"></output></widget>

用 `*` 表示乘法，`^` 表示乘方。条件表达式写成 `if(条件,真值,假值)`。带名称的结果可供后面的公式使用。

## 参数联动

`grid` 自动分栏，`row` 横向排列，`compact` 收紧间距。开关返回 1 或 0，隐藏控件会保留参数。

~~~quinternion
<section data-layout="grid">
  <label>场景 <input type="text" name="场景" placeholder="名称"></label>
  <label>页数 <input type="number" name="页数" value="3"></label>
  <label>每页字数 <select name="字数" data-ui="segments">
    <option value="250">250</option><option value="300">300</option>
  </select></label>
</section>
<label><input type="checkbox" name="预留" data-ui="switch"> 预留 10%</label>
<p data-show="预留">已计入修改余量</p>
<p><output data-text="场景"></output> <output data-expr="round(页数*字数*(1+预留/10))" data-unit="字"></output></p>
<button data-set="页数" data-value="页数+1">加一页</button>
<button>复位</button>
~~~

## 绘制曲线

横坐标变量为 `x`。坐标范围使用数字，纵轴留空时自动适配。

~~~quinternion
<label>斜率 <input type="range" name="a" min="-2" max="2" step="0.1" value="1"></label>
<canvas data-plot="a*x" data-xmin="-5" data-xmax="5" data-ymin="-10" data-ymax="10"></canvas>
~~~

组件只支持声明式控件和算式，不执行脚本、事件处理、外部样式、文件访问或网络请求。
