// Shared by the collaboration profile and the local writing agent.
export const avatarTools='<div class="profile-tools"><button type="button" class="button" id="profile-upload">上传</button><button type="button" class="button" id="profile-clear">移除</button><input id="profile-file" hidden type="file" accept="image/png,image/jpeg,image/webp,image/gif"></div><div id="crop-area" hidden><canvas id="crop-image" width="640" height="480" aria-label="框选" tabindex="0"></canvas><div class="crop-range"><span>缩放</span><input aria-label="缩放" type="range" id="crop-scale" min="1" max="6" step=".01" value="1"><button type="button" id="crop-reset" class="button">复位</button></div></div>';

export function mountAvatar({form,preview,status,initial,renderDefault,expand}){
  const $=id=>form.querySelector('#'+id);
  const file=$('profile-file'),canvas=$('crop-image'),scale=$('crop-scale');
  const ctx=canvas.getContext('2d');
  let photo=initial||'', source=null,rect,box,drag,round=0,busy=false;
  const clamp = N.clamp;
  function thumb(size) {
    const target = document.createElement('canvas');
    target.width = target.height = size;
    target
      .getContext('2d')
      .drawImage(
        source,
        (box.x - rect.x) / rect.k,
        (box.y - rect.y) / rect.k,
        box.size / rect.k,
        box.size / rect.k,
        0,
        0,
        size,
        size
      );
    return target;
  }
  function draw() {
    const { x, y, size } = box;
    ctx.clearRect(0, 0, 640, 480);
    ctx.drawImage(source, rect.x, rect.y, rect.w, rect.h);
    ctx.fillStyle = 'rgba(10,18,36,.62)';
    ctx.fillRect(0, 0, 640, 480);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, size, size);
    ctx.clip();
    ctx.drawImage(source, rect.x, rect.y, rect.w, rect.h);
    ctx.restore();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 3;
    ctx.strokeRect(x, y, size, size);
    ctx.strokeStyle = 'rgba(255,255,255,.65)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'white';
    for (const a of [x, x + size]) for (const b of [y, y + size]) ctx.fillRect(a - 7, b - 7, 14, 14);
    scale.value = Math.min(rect.w, rect.h) / size;
    Controls.sync(scale);
    preview.replaceChildren(thumb(112));
  }
  function update(x, y, size) {
    const max = Math.min(rect.w, rect.h);
    size = clamp(size, max / 6, max);
    box = {
      x: clamp(x, rect.x, rect.x + rect.w - size),
      y: clamp(y, rect.y, rect.y + rect.h - size),
      size,
    };
    draw();
  }
  function reset() {
    const k = Math.min(640 / source.width, 480 / source.height);
    const w = source.width * k,
      h = source.height * k;
    rect = { x: (640 - w) / 2, y: (480 - h) / 2, w, h, k };
    const size = Math.min(w, h) * 0.84;
    update((640 - size) / 2, (480 - size) / 2, size);
  }
  const point = (e) => {
    const r = canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.x) * 640) / r.width, y: ((e.clientY - r.y) * 480) / r.height };
  };
  canvas.onpointerdown = (e) => {
    if (!source) return;
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    const { x, y } = point(e);
    const right = x > box.x + box.size / 2,
      bottom = y > box.y + box.size / 2;
    const corner =
      Math.abs(x - box.x - (right ? box.size : 0)) < 23 &&
      Math.abs(y - box.y - (bottom ? box.size : 0)) < 23;
    const inside = x >= box.x && y >= box.y && x <= box.x + box.size && y <= box.y + box.size;
    drag = { x, y, box, corner, inside, right, bottom };
  };
  canvas.onpointermove = (e) => {
    if (!drag) return;
    const { x, y } = point(e),
      { box: b, right, bottom } = drag;
    const dx = x - drag.x,
      dy = y - drag.y;
    if (drag.corner) {
      const size = b.size + ((right ? dx : -dx) + (bottom ? dy : -dy)) / 2;
      update(b.x + (right ? 0 : b.size - size), b.y + (bottom ? 0 : b.size - size), size);
    } else if (drag.inside) update(b.x + dx, b.y + dy, b.size);
    else {
      const size = Math.max(Math.abs(dx), Math.abs(dy));
      update(drag.x - (dx < 0 ? size : 0), drag.y - (dy < 0 ? size : 0), size);
    }
  };
  canvas.onpointerup = canvas.onpointercancel = canvas.onlostpointercapture = () => (drag = null);
  canvas.onkeydown = (e) => {
    if(!source)return;
    const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!dir) return;
    e.preventDefault();
    update(box.x + dir[0] * 3, box.y + dir[1] * 3, box.size);
  };
  scale.oninput = () => {
    if(!source)return;
    const size = Math.min(rect.w, rect.h) / Number(scale.value);
    update(box.x + (box.size - size) / 2, box.y + (box.size - size) / 2, size);
  };
  canvas.onwheel = (e) => {
    if(!source)return;
    e.preventDefault();
    scale.value = Number(scale.value) * (e.deltaY < 0 ? 1.09 : 0.92);
    scale.oninput();
  };
  $('crop-reset').onclick = ()=>{if(source)reset();};
  $('profile-upload').onclick = () => file.click();
  $('profile-clear').onclick = () => {
    round++;busy=false;drag=null;
    source?.close();
    source = null;
    photo = '';
    $('crop-area').hidden = true;
    status.textContent = '';
    renderDefault();
  };
  async function load(f) {
    if (!f) return;
    const ticket = ++round;busy=true;
    try {
      if (
        !['image/jpeg', 'image/webp', 'image/png', 'image/gif'].includes(f.type) ||
        f.size > 16 * 1024 * 1024
      )
        throw Error('请选择 16 MB 内的图片');
      const image = await createImageBitmap(f);
      if (!form.isConnected || ticket !== round) {
        image.close();
        return;
      }
      source?.close();
      source = image;drag=null;expand?.();
      status.textContent = '';
      $('crop-area').hidden = false;
      reset();
    } catch (e) {
      if (form.isConnected && ticket===round) status.textContent = e.name === 'Error' ? e.message : '图片读取失败';
    }finally{
      if(ticket===round)busy=false;
    }
  }
  file.onchange = () => {
    load(file.files[0]);
    file.value = '';
  };
  form.ondragover = (e) => e.preventDefault();
  form.ondrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    load(e.dataTransfer.files[0]);
  };
  form.onpaste = (e) => {
    if (e.clipboardData.files.length) {
      e.preventDefault();
      load(e.clipboardData.files[0]);
    }
  };
  const observer = new MutationObserver(() => {
    if (!form.isConnected) {
      observer.disconnect();
      round++;drag=null;source?.close();
      source = null;
    }
  });
  observer.observe(document.getElementById('modal-root'), { childList: true, subtree: true });
  return {
    pick:()=>file.click(),
    get cropped(){return !!source;},
    get current(){return photo;},
    get busy(){return busy;},
    value:()=>source?thumb(96).toDataURL('image/webp',.84):photo
  };
}
