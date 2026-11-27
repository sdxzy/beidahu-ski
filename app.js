import {MountainScene,difficultyKey} from './scene.js';
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const link=(url,text)=>`<a href="${escape(url)}" target="_blank" rel="noreferrer">${escape(text)} ↗</a>`;
const levelLabels={easy:'初级',intermediate:'中级',advanced:'高级',unknown:'分级待核实',park:'地形公园中心线'};
const priorityNames={primary:'主力候选',warmup:'热身与恢复',secondary:'拓展候选',connector:'连接与通行',defer:'高级或待核实',caution:'谨慎选择'};
let scene,geo,guide,trip,locations,selected=null,filter='recommended',query='',profileScale=null,toastTimer;
let state={saved:[],trip:{start:'',end:'',people:null},page:'mountain'};
try{const cached=JSON.parse(localStorage.getItem('beidahu-public-plan-v1')||'null');if(cached)state={...state,...cached,trip:{...state.trip,...cached.trip}};}catch{}
// This calculator describes one room for at most two adults, not a group booking.
if(![1,2].includes(Number(state.trip.people)))state.trip.people=null;else state.trip.people=Number(state.trip.people);
function persist(){try{localStorage.setItem('beidahu-public-plan-v1',JSON.stringify(state));}catch{}}
function toast(text){$('#toast').textContent=text;$('#toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').hidden=true,2800);}
function showPage(page){if(!['mountain','plan','stay','travel'].includes(page))page='mountain';$$('.page').forEach(e=>e.hidden=e.id!==`page-${page}`);$$('[data-page]').forEach(b=>{b.classList.toggle('active',b.dataset.page===page);if(b.dataset.page===page)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});state.page=page;persist();if(page!=='mountain')scene?.pause();else requestAnimationFrame(()=>scene?.resize());if(page==='plan')renderPlan();}
$$('[data-page]').forEach(b=>b.addEventListener('click',()=>showPage(b.dataset.page)));
function adviceFor(r){if(r.routeType==='park'||r.calibration?.status==='name_match_length_discrepancy')return null;return guide.routes.find(g=>g.matchAliases?.some(a=>r.name.replace(/（.*?）/g,'')===a))||null;}
function routeLevel(r){if(r.routeType==='park')return '地形公园 · 非设施实测';const current=r.currentSeasonReports?.[0];return current?.difficulty?`${current.difficulty} · 当季报道`:r.official?.difficultyOriginal?`${r.official.difficultyOriginal} · ${r.calibration?.status==='name_match_length_discrepancy'?'同名旧表，范围待核实':'官网旧表'}`:`${levelLabels[difficultyKey(r)]} · OSM`;}
function hasWidthReference(r){return r.width?.referenceBandAllowed===true;}
function widthText(r){return r.width?.officialAverageM?`${r.width.officialAverageM} m`:'未公开';}
function slopeText(r){return r.official?.averageGradePercent!=null?`${r.official.averageGradePercent}%${r.official.averageGradeStatus==='explicit_percent'?'':'（推定）'}`:r.profile.lengthM<100?'数据不足':`约 ${r.profile.netAverageSlopeDeg}°`;}
function isRecommended(r){return r.routeType!=='park'&&['primary','warmup','secondary'].includes(r.advice?.priority);}
function orderedRoutes(){const order=['阳光大道','星光大道','D14青云大道','H6岗梁道','H10追风大道','H18南楼大道'];return [...geo.runs].sort((a,b)=>{const x=order.indexOf(a.name),y=order.indexOf(b.name);return (x<0?100:x)-(y<0?100:y)||a.name.localeCompare(b.name,'zh-CN',{numeric:true});});}
function renderRouteList(){
  let list=orderedRoutes();if(filter==='recommended')list=list.filter(isRecommended);if(filter==='saved')list=list.filter(r=>state.saved.includes(r.id));if(query)list=list.filter(r=>`${r.name} ${r.advice?.recommendedUse||''}`.toLowerCase().includes(query));
  $('#route-count').textContent=`${list.length} 组线路 · 社区分段不等于独立雪道数`;
  $('#route-list').innerHTML=list.length?list.map(r=>`<button type="button" class="route-card route-item ${selected?.id===r.id?'active is-selected selected':''}" data-route-id="${r.id}" aria-pressed="${selected?.id===r.id}"><span class="route-card-title"><i class="difficulty-dot ${difficultyKey(r)}"></i>${escape(r.name)}</span><span class="route-card-meta route-meta">${(r.profile.lengthM/1000).toFixed(2)} km · ${widthText(r)==='未公开'?'宽度待核实':(hasWidthReference(r)?'旧表均宽 ':'旧表参考 ')+widthText(r)}</span><span class="route-card-use">${escape(r.routeType==='park'?'仅有中心线，入门设施待核实':r.advice?.recommendedUse||'未列入优先推荐')}</span></button>`).join(''):'<p class="empty-state">没有匹配线路。试试其他名称或筛选。</p>';
  if(filter==='all'&&!query&&trip.missingRoutes?.length)$('#route-list').insertAdjacentHTML('beforeend',trip.missingRoutes.map(r=>`<div class="empty-state"><strong>${escape(r.name)}</strong><br>官网有资料，缺少可靠线路坐标；暂不能沉浸预览。</div>`).join(''));
}
$('#route-list').addEventListener('click',e=>{const b=e.target.closest('[data-route-id]');if(b)selectRoute(b.dataset.routeId);});
$('#route-search').addEventListener('input',e=>{query=e.target.value.trim().toLowerCase();renderRouteList();});
$$('[data-filter]').forEach(b=>b.addEventListener('click',()=>{filter=b.dataset.filter;$$('[data-filter]').forEach(x=>{x.classList.toggle('active',x===b);x.setAttribute('aria-pressed',x===b);});renderRouteList();}));
function directionNote(r){
  if(r.previewDirection?.automaticPlaybackAllowed===false)return '地图标记为交替通行或方向存在冲突，暂停自动滑行演示；可拖动进度观察地形，现场方向仍需核实。';
  if(r.previewDirection?.basis==='source_oneway')return '预览保留地图单向标记；若沿线短段上升也不擅自反转。此标记仍不是当日运营方向认证。';
  return '预览顺序仅供看地形；没有核实当前允许滑行方向，不能用播放方向导航。';
}
function selectRoute(id){
  const r=geo.runs.find(r=>r.id===id);if(!r)return;selected=r;$('#route-title').textContent=r.name;$('#route-tag').textContent=routeLevel(r);
  $('#route-advice').textContent=r.routeType==='park'?(r.parkDisclaimer||'仅复原社区地图中心线；障碍、雪包、难度和开放状态未核实。'):r.advice?`${r.advice.recommendedUse}。${r.advice.practiceRecommendation}`:'这条线路尚未得到针对你水平的明确推荐。先核实官方分级、宽度、开放情况，再决定是否尝试。';
  $('#route-metrics').innerHTML=[
    ['地图水平线长',`${(r.profile.lengthM/1000).toFixed(2)} km`,'沿公开中心线测量'],
    ['端点高差',`${Math.round(r.profile.netDropM)} m`,'历史地形估计'],
    ['官网平均宽度',widthText(r),r.width?(hasWidthReference(r)?'旧表整条均值 · 非逐点宽度':'同名范围存疑 · 仅资料参考'):'没有可靠宽度，保留未知'],
    [r.official?.averageGradePercent!=null?'官网平均坡度':'净平均坡度估计',slopeText(r),r.official?.averageGradePercent!=null?`约 ${(Math.atan(r.official.averageGradePercent/100)*180/Math.PI).toFixed(1)}° · ${r.official.averageGradeStatus==='explicit_percent'?'旧表':'按%解读，原表未标单位'}`:r.profile.lengthM<100?'线路短于100米，保持未知':'DEM估计 · 非最大坡度']
  ].map(([label,value,note])=>`<div class="metric"><span>${label}</span><strong>${value}</strong><small>${note}</small></div>`).join('');
  const off=r.official;$('#route-evidence').innerHTML=`<p>${link(`https://www.openstreetmap.org/way/${r.sourceIds[0]}`,'线路：OpenStreetMap')} · 2026-11-27 复核快照，来源对象 ${r.sourceIds.join('、')}。</p><p>沿线坡度以历史地形的至少 100 米、通常 120 米窗口估算，不能识别雪包、短陡坎或新修雪面。${escape(directionNote(r))}</p>${off?`<p>${link(off.sourceUrl,'官方旧表')}：长度 ${off.lengthM}、落差 ${off.verticalDropM}、平均宽度 ${off.averageWidthM}（按上下文以米解释），平均坡度 ${off.averageGradePercent}%${off.averageGradeStatus==='explicit_percent'?'':'（按相邻行推定为百分比，原表缺单位）'}。原表未标雪季，长度/落差/宽度列未明写单位，不能当作当季实测。</p>`:'<p>没有匹配的官方宽度资料，场景只画中心线。</p>'}${r.sourceWays?.some(w=>w.tags?.['piste:grooming']==='backcountry')&&off?.grooming?.includes('机压')?'<p class="evidence-flag">雪面类型来源不一致：地图标作非机压路线，官网旧表写机压雪。当前是否压雪需现场核实。</p>':''}${r.currentSeasonReports?.length?`<p>当季报道：${r.currentSeasonReports.map(s=>`${s.reportedLengthM} m、${s.difficulty}，${link(s.sourceUrl,'查看来源')}`).join('；')}。与地图及旧表口径不同，分别保留。</p>`:''}<p>${hasWidthReference(r)?'沿线色带按官网旧表平均宽度示意，不是实测边界。不能据此判断最窄处或每一段的实际宽度。':r.width?'旧表数值与这段地图范围的对应关系存疑，因此只显示中心线，不铺均宽色带。':'细线仅表示路线，粗细不代表真实宽度。'}当日开放和雪况：待核实。</p>${r.calibration?`<p>范围核对：${escape(r.calibration.note)}同名地图分段合计 ${r.calibration.groupMapLengthM} m，旧表 ${r.calibration.officialLengthM} m；两者测量口径不同，未强行拉伸路线。</p>`:''}${r.previewDirection?.automaticPlaybackAllowed===false?'<p class="evidence-flag">方向信息不足，已暂停自动滑行演示。可拖动进度查看山形。</p>':''}${r.advice?.limitations?.length?`<p>选道提醒：${r.advice.limitations.map(escape).join(' ')}</p>`:''}`;
  $('#save-route').disabled=false;$('#play-route').disabled=r.previewDirection?.automaticPlaybackAllowed===false;$('#follow-rider').disabled=r.previewDirection?.automaticPlaybackAllowed===false;$('#route-progress').disabled=false;updateSaveButton();drawProfile();renderWidth(r);scene.setRoute(id);renderRouteList();
}
function drawProfile(){
  if(!selected)return;const svg=$('#elevation-profile'),w=svg.clientWidth||700,h=105,left=42,right=w-10,top=15,bottom=78,s=selected.samples;
  const lo=Math.floor(selected.profile.minElevationM/50)*50,hi=Math.max(lo+50,Math.ceil(selected.profile.maxElevationM/50)*50);const x=d=>left+d/selected.profile.lengthM*(right-left),y=z=>bottom-(z-lo)/(hi-lo)*(bottom-top);profileScale={x,y,left,right,lo,hi};
  svg.setAttribute('viewBox',`0 0 ${w} ${h}`);const line=s.map((v,i)=>`${i?'L':'M'}${x(v[2]).toFixed(2)},${y(v[3]).toFixed(2)}`).join(' ');
  svg.innerHTML=`<defs><linearGradient id="profile-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#8caa92" stop-opacity=".25"/><stop offset="100%" stop-color="#8caa92" stop-opacity="0"/></linearGradient></defs><path d="${line}L${right},${bottom}L${left},${bottom}Z" fill="url(#profile-fill)"/><path d="${line}" fill="none" stroke="#739b83" stroke-width="1.7"/><line x1="${left}" x2="${right}" y1="${bottom}" y2="${bottom}" stroke="#dbe5dc"/><text x="0" y="18" font-size="9" fill="#7c8e80">${hi} m</text><text x="0" y="${bottom}" font-size="9" fill="#7c8e80">${lo} m</text><text x="${left}" y="100" font-size="9" fill="#7c8e80">0</text><text x="${right}" y="100" text-anchor="end" font-size="9" fill="#7c8e80">${(selected.profile.lengthM/1000).toFixed(2)} km</text><line id="profile-position" x1="${left}" x2="${left}" y1="${top}" y2="${bottom}" stroke="#d67546" stroke-width="1" stroke-dasharray="3 3"/><circle id="profile-dot" cx="${left}" cy="${y(s[0][3])}" r="4" fill="#d67546"/>`;
}
function onProgress(s){$('#route-progress').value=Math.round(s.progress*1000);$('#scrub-caption').textContent=`路线进度 ${Math.round(s.progress*100)}%`;$('#hud-distance').textContent=`${Math.round(s.distance)} m`;$('#hud-slope').textContent=s.slope==null?'无可靠估计':`约 ${s.slope.toFixed(1)}°`;$('#hud-altitude').textContent=`${Math.round(s.altitude)} m`;if(profileScale){const x=profileScale.x(s.distance);$('#profile-position')?.setAttribute('x1',x);$('#profile-position')?.setAttribute('x2',x);$('#profile-dot')?.setAttribute('cx',x);$('#profile-dot')?.setAttribute('cy',profileScale.y(s.altitude));}}
function renderWidth(r){
  const width=r.width?.officialAverageM,known=hasWidthReference(r),hasValue=Number.isFinite(width)&&width>0;
  $('#map-width-value').textContent=hasValue?`${width} m`:'未知';
  $('#map-width-note').textContent=known?'官网旧表整道均值 · 非此处实测':hasValue?'同名旧表值 · 范围存疑，不画色带':'没有可靠数值，不推测边界';
  $('#map-width-focus').textContent=known?'近看道宽 ↗':'看人物比例 ↗';
  $('#width-context-title').textContent=known?`${r.name} · 旧表平均宽度 ${width} 米`:hasValue?`${r.name} · 同名旧表 ${width} 米，范围待核实`:`${r.name} · 宽度待核实`;
  $('#width-context-copy').innerHTML=`${known?'橙色带就是选中的雪道，横尺直接标出平均宽度。沿线色带按官网旧表平均宽度示意，不是实测边界；实际各段可能更宽或更窄。':hasValue?'同名路线与旧表长度差异较大，暂不把均宽套在整条地图线上。旧表数值保留供核对。':'此道宽度待核实，只画中心线，不推测宽度。'} ${known?'点“近看道宽”可比较人与道宽':'点“看人物比例”可近看滑手'}，滑手约 1.75 米、板长 1.55 米。 ${r.calibration?.status==='name_match_length_discrepancy'?'<strong>此道地图长度与旧表明显不同，均宽仅作同名资料参考。</strong> ':''}${hasValue?link(r.width.sourceUrl,'宽度原表'):''}`;
}
function focusRider(mode){if(!selected)return;scene.setView(mode);$('#map-stage').scrollIntoView({behavior:'smooth',block:'center'});}
function setMapViewActive(view){['route','all','top'].forEach(v=>{const b=$(`#view-${v}`);b.classList.toggle('active',v===view);b.setAttribute('aria-pressed',v===view);});}
function onMode(mode){
  setMapViewActive(mode==='orbit'?'route':null);
  ['orbit','width','follow','ride'].forEach(m=>{const b=$(`#view-${m}`);b.classList.toggle('active',m===mode);b.setAttribute('aria-pressed',m===mode);});
  $('#live-hud').hidden=mode==='orbit';$('#camera-notice').hidden=mode==='orbit';
  $('#map-help').textContent=mode==='orbit'?'橙色为选中雪道 · 拖动旋转 · 滚轮缩放':mode==='width'?'宽度是整道平均值 · 人物没有放大':'沿中心线滑行演示 · 不是速度或动作教学';
  $('#camera-notice').textContent=mode==='width'?(hasWidthReference(selected)?'平均宽度示意 · 非实测边界':selected?.width?'范围待核实 · 仅显示人物比例':'宽度未知 · 仅显示人物比例'):mode==='ride'?'视点距地面 1.6 m · 历史地形，非实测雪面':'近距离跟随 · 身高约 1.75 m / 板长 1.55 m';
}
function onPlay(playing){$('#play-route').textContent=selected?.previewDirection?.automaticPlaybackAllowed===false?'方向待核实':playing?'Ⅱ 暂停预览':'▶ 滑行演示';$('#play-route').setAttribute('aria-pressed',playing);}
['orbit','width','follow','ride'].forEach(m=>$(`#view-${m}`).addEventListener('click',()=>focusRider(m)));
$('#map-width-focus').addEventListener('click',()=>focusRider('width'));
$('#follow-rider').addEventListener('click',()=>{focusRider('follow');scene.play(Number($('#play-speed').value));});
$('#view-route').addEventListener('click',()=>scene?.setView('orbit'));
$('#view-all').addEventListener('click',()=>{scene?.overview();setMapViewActive('all');});$('#view-top').addEventListener('click',()=>{scene?.overview(true);setMapViewActive('top');});
$('#fullscreen').addEventListener('click',async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await $('#map-stage').requestFullscreen();}catch{toast('当前浏览器不支持全屏，可继续在页面中预览。');}});
$('#play-route').addEventListener('click',()=>{if(scene.playing)scene.pause();else scene.play(Number($('#play-speed').value));});$('#play-speed').addEventListener('change',e=>{if(scene)scene.speed=Number(e.target.value);});
$('#route-progress').addEventListener('input',e=>{scene.pause();scene.seek(Number(e.target.value)/1000);});
let profileDragging=false;function profileSeek(e){if(!selected||!profileScale)return;const b=$('#elevation-profile').getBoundingClientRect(),p=(e.clientX-b.left-profileScale.left)/(profileScale.right-profileScale.left);scene.pause();scene.seek(p);}
$('#elevation-profile').addEventListener('pointerdown',e=>{profileDragging=true;e.currentTarget.setPointerCapture(e.pointerId);profileSeek(e);});$('#elevation-profile').addEventListener('pointermove',e=>{if(profileDragging)profileSeek(e);});$('#elevation-profile').addEventListener('pointerup',()=>profileDragging=false);
function updateSaveButton(){if(!selected)return;const saved=state.saved.includes(selected.id);$('#save-route').textContent=saved?'✓ 已加入计划':'＋ 加入滑行计划';$('#save-route').classList.toggle('saved',saved);}
$('#save-route').addEventListener('click',()=>{if(!selected)return;if(state.saved.includes(selected.id))state.saved=state.saved.filter(id=>id!==selected.id);else state.saved.push(selected.id);persist();updateSaveButton();renderRouteList();renderPlan();toast(state.saved.includes(selected.id)?'已加入候选清单':'已移出候选清单');});
$('#add-starters').addEventListener('click',()=>{for(const name of ['阳光大道','星光大道','D14青云大道']){const r=geo.runs.find(r=>r.name===name);if(r&&!state.saved.includes(r.id))state.saved.push(r.id);}persist();renderPlan();renderRouteList();updateSaveButton();});
function renderPlan(){if(!geo)return;const runs=geo.runs.filter(r=>state.saved.includes(r.id));$('#saved-count').textContent=runs.length;
  $('#saved-routes').innerHTML=runs.length?runs.map(r=>`<article class="saved-card"><h3>${escape(r.name)}</h3><p>${escape(r.routeType==='park'?'公园中心线 · 设施与开放待核实':r.advice?.recommendedUse||'待确认适合程度')} · ${(r.profile.lengthM/1000).toFixed(2)} km</p><p>${escape(r.routeType==='park'?'不作为普通中级巡游线；现场确认入门设施、难度与通行规则后再决定。':r.advice?.longRunRecommendation||'先核实分级、开放与通行空间。')}</p><div><button data-preview="${r.id}">查看 3D ↗</button><button data-remove="${r.id}">移出计划</button></div></article>`).join(''):'<p class="empty-state">还没有候选雪道。可以先加入阳光、星光与青云，再按当天雪况调整。</p>';
  $('#comparison tbody').innerHTML=runs.map(r=>`<tr><td>${escape(r.name)}</td><td>${widthText(r)}${r.width?'（旧表均值）':''}</td><td>${slopeText(r)}${r.official?'（旧表）':'（估计）'}</td><td>${escape(r.routeType==='park'?'地形公园，设施与开放待核实':r.advice?.recommendedUse||'待核实')}</td><td><button data-preview="${r.id}">预览</button></td></tr>`).join('');
}
$('#page-plan').addEventListener('click',e=>{const preview=e.target.closest('[data-preview]'),remove=e.target.closest('[data-remove]');if(preview){showPage('mountain');selectRoute(preview.dataset.preview);window.scrollTo({top:0});}if(remove){state.saved=state.saved.filter(id=>id!==remove.dataset.remove);persist();renderPlan();renderRouteList();updateSaveButton();}});
function renderHotels(){
  $('#price-note').textContent=trip.priceNote;
  $('#hotel-cards').innerHTML=trip.hotels.map((h,i)=>`<article class="hotel-card"><div class="hotel-card-visual"><span>${escape(h.sceneLabel||'BEIDAHU · STAY')}</span><b>0${i+1}</b></div><div class="hotel-body"><div class="hotel-title"><h3>${escape(h.name)}</h3><span class="hotel-badge">${escape(h.tag)}</span></div><div class="hotel-price"><strong>${h.price?.amount?'¥ '+Number(h.price.amount).toLocaleString('zh-CN'):'房价待询'}</strong><span>${escape(h.price?.unit||'没有可靠公开报价')}</span></div><div class="hotel-price-note">${escape(h.price?.note||'保留未知，请按自己的日期查询。')}</div><p>${escape(h.description)}</p><div class="hotel-facts"><div><span>位置</span>${escape(h.location)}</div><div><span>吃住环境</span>${escape(h.environment)}</div><div><span>套餐</span>${escape(h.package)}</div><div><span>退改</span>${escape(h.cancellation)}</div></div><div class="hotel-links">${h.links.map(l=>link(l.url,l.label)).join('')}${h.mapId&&locations.hotels.find(p=>p.id===h.mapId)?.coordinates?`<button data-hotel="${h.mapId}">在山体中定位 ↗</button>`:'<span class="muted">地图坐标待核实</span>'}</div></div></article>`).join('');
  $('#food-guide').innerHTML=trip.food.map(f=>`<article class="food-item"><h3>${escape(f.title)}</h3><p>${escape(f.text)}</p>${f.url?link(f.url,'资料来源'):''}</article>`).join('');
}
$('#hotel-cards').addEventListener('click',e=>{const b=e.target.closest('[data-hotel]');if(!b)return;const h=locations.hotels.find(h=>h.id===b.dataset.hotel);if(!h?.coordinates)return;showPage('mountain');requestAnimationFrame(()=>{scene.resize();scene.focusLocation(h.coordinates,h.name);});toast(h.note||'显示地图位置，不代表酒店或雪具房入口。');window.scrollTo({top:0});});
function renderTravel(){
  $('#transport-cards').innerHTML=trip.transport.map(t=>`<article class="transport-card ${t.recommended?'recommended':''}"><div class="transport-top"><span>${escape(t.kicker)}</span><span>${escape(t.badge)}</span></div><h2>${escape(t.title)}</h2><div class="journey">${escape(t.route)}</div><div class="transport-details">${t.details.map(d=>`<p><strong>${escape(d.label)}</strong><br>${escape(d.text)}</p>`).join('')}</div>${t.links.map(l=>link(l.url,l.label)).join('')}</article>`).join('');
  $('#travel-timeline').innerHTML=trip.timeline.map(t=>`<article class="timeline-item"><strong>${escape(t.time)}</strong><p>${escape(t.text)}</p></article>`).join('');
}
function budget(){
  const nights=Math.round((new Date(state.trip.end+'T00:00:00+08:00')-new Date(state.trip.start+'T00:00:00+08:00'))/86400000),people=state.trip.people;
  if(!Number.isFinite(nights)||nights<=0||![1,2].includes(people)){
    $('#budget-total').textContent='先设置自己的日期和人数，再填入实际报价。';
    $('#trip-open').textContent='设置我的行程';
    return;
  }
  $('#trip-open').innerHTML=`${state.trip.start.replaceAll('-','.')} — ${state.trip.end.replaceAll('-','.')}<span>${people} 人 · ${nights} 晚</span>`;
  if(['room','ski','food','travel'].some(k=>$(`#budget-${k}`).value==='')){
    $('#budget-total').textContent='请填齐报价；没有额外费用的项目可填 0。';
    return;
  }
  const values=['room','ski','food','travel'].map(k=>Math.max(0,Number($(`#budget-${k}`).value)||0));const [room,ski,food,travel]=values,total=room*nights/people+ski+food*(nights+1)+travel;
  $('#budget-total').innerHTML=`${nights} 晚 · ${people} 位成人同住一间房 · 每人估算<strong>¥ ${Math.round(total).toLocaleString('zh-CN')}</strong>其中住宿 ¥ ${Math.round(room*nights/people).toLocaleString('zh-CN')} / 人；未含教练、接驳与机动。`;
  $('#trip-open').innerHTML=`${state.trip.start.replaceAll('-','.')} — ${state.trip.end.replaceAll('-','.')}<span>${people} 人 · ${nights} 晚</span>`;
}
['room','ski','food','travel'].forEach(k=>$(`#budget-${k}`).addEventListener('input',budget));
function openTrip(){for(const [id,v] of [['start',state.trip.start],['end',state.trip.end],['people',state.trip.people]])$(`#trip-${id}`).value=v??'';$('#trip-error').textContent='';$('#trip-dialog').showModal();}
$('#trip-open').addEventListener('click',openTrip);$$('[data-open-trip]').forEach(b=>b.addEventListener('click',openTrip));
$('#trip-save').addEventListener('click',()=>{const start=$('#trip-start').value,end=$('#trip-end').value,people=Number($('#trip-people').value);if(!start||!end||end<=start||people<1||people>2||!Number.isInteger(people)){ $('#trip-error').textContent='退房需晚于入住，此预算限一间房的 1–2 位成人；更多人需另查房型与套餐。';return;}state.trip={start,end,people};persist();budget();$('#trip-dialog').close();toast('已在此浏览器保存行程；请自行核对实时价格。');});
function openData(){$('#data-dialog').showModal();}$('#about-data').addEventListener('click',openData);$$('[data-open-data]').forEach(b=>b.addEventListener('click',openData));
function terrainDescription(){return geo.terrain.displaySummary||'Copernicus DEM GLO-30 历史高程，高度比例 1:1。';}
function terrainSourceUrl(){return geo.provenance?.terrain?.registry||'https://registry.opendata.aws/copernicus-dem/';}
function renderCalibration(){
  const audit=geo.meta.calibrationAudit,known=geo.runs.filter(r=>r.width).length,drawn=geo.runs.filter(hasWidthReference).length;
  $('#calibration-summary').innerHTML=`<div class="calibration-badges"><span>${geo.runs.length} 组公开中心线</span><span>${drawn} 组均宽示意</span><span>${known-drawn} 组范围存疑</span><span>逐点边界：未取得</span></div>
  <p><strong>山体：</strong>${escape(terrainDescription())}${link(terrainSourceUrl(),'高程来源')}。采集年份、数据发布年份和本次下载日期分开记录；网格大小不等于测量精度。</p>
  <p><strong>路线：</strong>2026-11-27 再次下载并核对 OpenStreetMap，源对象与前一日快照一致。保留原始坐标、单向标记和全部站点资料，未为贴合画面而移动路线。${link('https://www.openstreetmap.org/copyright','OSM 来源')}</p>
  <p><strong>宽度：</strong>官网旧表的 34 个条目已复核。本页 ${known} 组线路匹配到 ${audit?.matchedOfficialNames||32} 个名称或编号；其中 ${known-drawn} 组存在范围差异，只显示旧表参考值，不绘制整道均宽。其余 ${drawn} 组仍只是平均宽度示意，未测左右边界或最窄处。${link('https://www.beidahu.com/about/6.html','看官网原表')}</p>
  <p><strong>范围存疑：</strong>${audit?.flaggedNames?.map(x=>escape(x.name)).join('、')} 的同名地图线长与旧表相差超过 25%。差异不证明哪一方有误，也不能据此拉伸、缩放雪道。</p>
  <p><strong>方向和索道：</strong>保留源单向规则，交替通行的路线暂停自动演示；训练专用索道保留源备注。附近站点按直线距离提示，不表示可换乘、可滑达或当天开放。</p>
  <p><strong>高德核验：</strong>官方提供 3D 地形与点高程接口，但北大湖当地的数据采集期和精度没有查到公开保证。独立验证结果不能代替雪面测绘；本页没有导出或拼接高德地形。${link('https://lbs.amap.com/api/javascript-api-v2/guide/map/3d-map','高德官方说明')}</p>
  <p><strong>当前用途：</strong>理解山体和候选路线。几何位置、逐点道宽、路口通行及实时开放尚未取得完整核验，因此没有启用现场导航。</p>`;
}
function renderDataInfo(){const known=geo.runs.filter(r=>r.width).length,drawn=geo.runs.filter(hasWidthReference).length;$('#data-explanation').innerHTML=`<p>资料复核：2026-11-27。使用可追溯的公开历史高程和社区地图，支持行前预览。</p><ul><li><strong>山体：</strong>${escape(terrainDescription())}历史表面不能反映当前积雪、整形、护网或数米级陡坎；高度不夸张。</li><li><strong>${geo.runs.length} 组中心线：</strong>含单列的 D8 公园线，不等于当季官方 81 条雪道完整覆盖；未给缺失雪道猜坐标。</li><li><strong>${known} 组旧表均宽参考，${drawn} 组可画示意。</strong>原表未标雪季，米制按上下文解释；6 组范围冲突只留参考值。色带不是实测边界，未知宽度保持未知。</li><li><strong>坡度按至少 100 米窗口估计。</strong>角度与百分比分开；不把均坡说成最陡坡。海拔曲线、画面和人物使用同一份地形。</li><li><strong>相机与场景：</strong>人眼高度模式以距模型表面 1.6 米为观察位置，不代表每个人的姿势或真实视野。林地只显示地图范围，没有放置推测的单棵树木；索道线高度是绘图偏移，非钢缆实测。</li><li><strong>${geo.stations?.length||0} 个地图站点：</strong>恢复原始名称与标签。相邻不等于连通，训练用备注不等于当日关闭公告；源方向也不能替代现场规则。</li><li><strong>D8 仅有公园中心线：</strong>没有可靠的跳台、道具、雪包几何，不套用同名普通道宽度，也不推荐据此起跳。</li><li><strong>开放与现场认路：</strong>当前没有逐日开放清单或校准后的导航路网，请以雪场标牌、封闭线及工作人员说明为准。</li></ul><p>${link('https://www.beidahu.com/about/6.html','官方雪道表')} · ${link(terrainSourceUrl(),'地形来源')} · ${link('https://www.openstreetmap.org/copyright','OSM 与 ODbL 许可')}</p><p>${link('./data/provenance.json','完整来源记录')} · ${link('./data/scene-data.json','场景数据快照')}</p>`;}

try{
  [geo,guide,trip,locations]=await Promise.all(['scene-data.json','rider-guide.json','trip.json','hotel-locations.json'].map(async name=>{const r=await fetch(`./data/${name}`);if(!r.ok)throw new Error(`${name}: ${r.status}`);return r.json();}));
  for(const r of geo.runs)r.advice=adviceFor(r);
  state.saved=state.saved.filter(id=>geo.runs.some(r=>r.id===id));renderRouteList();renderHotels();renderTravel();renderPlan();renderDataInfo();renderCalibration();budget();
  scene=new MountainScene($('#map-stage'),geo,{onSelect:selectRoute,onProgress,onMode,onPlay});$('#loading').hidden=true;
  selectRoute(geo.runs.find(r=>r.name==='阳光大道')?.id||geo.runs[0].id);showPage(state.page);new ResizeObserver(()=>drawProfile()).observe($('#elevation-profile'));
  document.documentElement.dataset.ready='true';
}catch(error){console.error(error);$('#loading').innerHTML=`<strong>场景暂时没有加载成功</strong><p>请检查网络或浏览器 WebGL 支持后刷新。${escape(error.message)}</p>`;$('#loading').setAttribute('role','alert');}
