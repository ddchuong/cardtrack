// Bump this on every deploy so old caches get purged and clients pick up new code.
const CACHE_NAME='cardtrack-v202612311649';
const APP_SHELL=['./','./index.html'];
// Thư viện Supabase (đúng phiên bản khai trong index.html) — kho riêng, không xoá khi lên bản mới
const LIB_CACHE='cardtrack-lib-1';
const LIB_URL='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0/dist/umd/supabase.js';

self.addEventListener('install',function(e){
  e.waitUntil((async function(){
    var c=await caches.open(CACHE_NAME);
    // cache:'reload' → bỏ qua HTTP cache của trình duyệt, tránh nhét index.html CŨ vào cache của bản mới
    await Promise.all(APP_SHELL.map(function(u){return c.add(new Request(u,{cache:'reload'})).catch(function(){})}));
  })());
  // skipWaiting: bản SW mới kích hoạt ngay (không kẹt "waiting" như trước — iPhone từng kẹt bản cũ hàng tuần).
  // Trang đang mở không bị reload; lần mở app kế tiếp sẽ nhận HTML mới.
  self.skipWaiting();
});

self.addEventListener('activate',function(e){
  e.waitUntil(caches.keys().then(function(ks){
    return Promise.all(ks.filter(function(k){return k!==CACHE_NAME&&k!==LIB_CACHE}).map(function(k){return caches.delete(k)}));
  }));
  self.clients.claim();
});

self.addEventListener('message',function(e){
  if(e.data&&e.data.type==='SKIP_WAITING')self.skipWaiting();
});

self.addEventListener('fetch',function(e){
  if(e.request.method!=='GET')return;
  var url=new URL(e.request.url);
  // Thư viện: phiên bản cố định → có trong kho thì dùng ngay, chưa có thì tải rồi cất
  if(e.request.url===LIB_URL){
    e.respondWith((async function(){
      var c=await caches.open(LIB_CACHE),hit=await c.match(LIB_URL);
      if(hit)return hit;
      var res=await fetch(e.request);
      if(res&&res.status===200&&res.type==='cors')e.waitUntil(c.put(LIB_URL,res.clone()));
      return res;
    })());
    return;
  }
  if(url.origin!==self.location.origin)return;
  // Không can thiệp sw.js (để "Check bản mới" đọc đúng phiên bản trên server)
  if(/\/sw\.js$/.test(url.pathname))return;

  // Stale-while-revalidate: trả bản CACHE NGAY (không chờ mạng → mượt cả khi wifi yếu / chập chờn),
  // đồng thời tải bản mới ở NỀN để cập nhật cache cho lần mở sau. Không lo kẹt bản cũ vì app đã có
  // cơ chế báo "🔄 Có bản mới / Tải lại" (ctVer so window.CT_BUILD với sw.js trên server).
  // Trước đây HTML dùng network-first + no-store → mỗi lần mở/‌foreground phải chờ tải nguyên file
  // HTML (~0.5MB) xong mới hiện, wifi kém là đơ.
  e.respondWith((async function(){
    var cache=await caches.open(CACHE_NAME);
    var cached=await cache.match(e.request);
    var netP=fetch(e.request).then(function(res){
      if(res&&res.status===200){cache.put(e.request,res.clone())}
      return res;
    }).catch(function(){return null});
    if(cached){ e.waitUntil(netP); return cached; }   // có cache → trả ngay, cập nhật nền (waitUntil: không bị kill giữa chừng)
    var net=await netP;                       // chưa có cache (lần đầu) → chờ mạng
    if(net) return net;
    // Offline: chỉ trả index.html cho điều hướng trang; tài nguyên khác (icon, manifest) trả lỗi mạng như bình thường
    if(e.request.mode==='navigate') return (await cache.match('./index.html')) || Response.error();
    return Response.error();
  })());
});
