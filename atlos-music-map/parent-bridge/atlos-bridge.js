/* ================= Atlos full-map surface =================
   Full mode （全圖） for 武陵 / 四號谷地 is rendered by the Atlos
   map engine (Terra-Online/Atlos, AGPL-3.0) in a same-origin
   iframe at atlos/ (talos/apps/music-map in the corresponding
   source). Tiles are generated locally from this site's own
   AKEData map images; no Atlos private assets are used. This
   page keeps owning playback, queue, loop, picker, share links
   and update restore; the iframe only renders the merged map,
   music-zone polygons, explicit text labels and jump markers,
   and reports taps back via postMessage. Switching surface
   never touches the playing deck. */
var atlosFrame = $("#atlos-frame");
var atlosReady = false;
var atlosPendingInit = null;
var atlosGroup = null;
var atlosViewByGroup = {};
var pendingAtlosView = null;
function atlosActive(){
  return !!(atlosFrame && !atlosFrame.hidden &&
            typeof isFullMapActive === "function" && isFullMapActive());
}
function atlosPost(msg){
  if(atlosFrame && atlosFrame.contentWindow)
    atlosFrame.contentWindow.postMessage(msg, window.location.origin);
}
function atlosSelectedZoneId(){
  if(state.zoneKey) return state.zoneKey;
  if(typeof WULING_CITY_ZONES !== "undefined"){
    for(var i = 0; i < WULING_CITY_ZONES.length; i++){
      var sh = WULING_CITY_ZONES[i];
      if(sh.tracks.length && sh.tracks.indexOf(state.track) > -1)
        return sh.zoneId;
    }
  }
  return null;
}
function atlosPayload(groupId){
  var set = placementSetForGroup(groupId);
  var regions = set ? set.layers.map(function(l){
    var r = fullRectFor(groupId, l.code);
    var name = localizeName(AREA_NAME[l.code] || l.code);
    return { code:l.code,
             rect:{ left:r.left, top:r.top,
                    width:r.width, height:r.height },
             ariaLabel:L3("聚焦" + name + "，顯示其曲目",
                          "聚焦" + name + "，显示其曲目",
                          "Focus " + name + " and show its tracks") };
  }) : [];
  var zones = [];
  if(groupId === "wuling" &&
     typeof WULING_CITY_ZONES !== "undefined"){
    WULING_CITY_ZONES.forEach(function(sh){
      var mapCode = sh.map || "map02lv002";
      if(!placementForCode("wuling", mapCode)) return;
      zones.push({
        zoneId:sh.zoneId, name:sh.name, mapCode:mapCode,
        tracks:sh.tracks.slice(),
        unknown:sh.zoneId === "EF-MAP02-UNKNOWN",
        points:sh.points.map(function(pt){
          return fullPointFor("wuling", mapCode, pt[0], pt[1]);
        })
      });
    });
  }
  /* explicit Homan-written text/jump entries only, transformed
     into merged coordinates; no label is ever auto-added */
  var labels = [], jumps = [], seenText = {}, seenJump = {};
  function inGroup(code){ return !!placementForCode(groupId, code); }
  if(typeof BUILTIN_TEXT_LABELS !== "undefined"){
    BUILTIN_TEXT_LABELS.forEach(function(l){
      if(!inGroup(l.map)) return;
      var pos = fullPointFor(groupId, l.map, l.x, l.y);
      if(!pos) return;
      seenText[l.map + "|" + l.text] = 1;
      labels.push({ text:localizeName(l.text), x:pos[0], y:pos[1],
                    size:l.size || 20 });
    });
  }
  if(typeof BUILTIN_JUMP_MARKERS !== "undefined"){
    BUILTIN_JUMP_MARKERS.forEach(function(j){
      if(!inGroup(j.map)) return;
      var pos = fullPointFor(groupId, j.map, j.x, j.y);
      if(!pos) return;
      seenJump[j.map + "|" + j.target + "|" + j.text] = 1;
      jumps.push({ text:j.text, x:pos[0], y:pos[1],
                   target:j.target, targetArea:j.targetArea,
                   direction:j.direction || "right",
                   ariaLabel:L3("前往" + localizeName(j.targetArea || j.text),
                                "前往" + localizeName(j.targetArea || j.text),
                                "Go to " + localizeName(j.targetArea || j.text)) });
    });
  }
  if(typeof coordPicker !== "undefined"){
    coordPicker.entries.forEach(function(e){
      if(!inGroup(e.map)) return;
      var pos = fullPointFor(groupId, e.map, e.x, e.y);
      if(!pos) return;
      if(e.type === "text" &&
         !seenText[e.map + "|" + (e.text || e.name)]){
        labels.push({ text:localizeName(e.text || e.name || ""),
                      x:pos[0], y:pos[1], size:e.size || 20 });
      } else if(e.type === "jump" &&
                !seenJump[e.map + "|" + e.target + "|" +
                          (e.text || e.name)]){
        var label = localizeName(e.text || e.name || e.targetArea || "");
        jumps.push({ text:label, x:pos[0], y:pos[1],
                     target:e.target, targetArea:e.targetArea,
                     direction:e.direction || "right",
                     ariaLabel:L3("前往" + localizeName(e.targetArea || label),
                                  "前往" + localizeName(e.targetArea || label),
                                  "Go to " + localizeName(e.targetArea || label)) });
      }
    });
  }
  /* 2026-12-24 user: full map shows no map text labels and no
     jump buttons. Authored label/jump data stays in the picker
     data above; it is simply not sent to the full-map surface. */
  return {
    zones:zones, regions:regions, labels:[], jumps:[],
    selectedZoneId:atlosSelectedZoneId(),
    focusedCode:viewing.map ? viewing.map.code : null,
    showLabels:false,
    showOutlines:document.body.getAttribute("data-show-outlines") === "on",
    lang:state.lang || "zh-TW"
  };
}
function atlosInit(groupId, map, opts){
  var payload = atlosPayload(groupId);
  var msg = {
    type:"ef-atlos:init", group:groupId,
    regionId:groupId === "wuling" ? "Wuling" : "Valley_4",
    zones:payload.zones, regions:payload.regions,
    labels:payload.labels, jumps:payload.jumps,
    selectedZoneId:payload.selectedZoneId,
    focusedCode:payload.focusedCode,
    showLabels:payload.showLabels,
    showOutlines:payload.showOutlines, lang:payload.lang
  };
  var restoreView = pendingAtlosView &&
    pendingAtlosView.group === groupId ? pendingAtlosView.view : null;
  if(restoreView){
    msg.view = restoreView;
    pendingAtlosView = null;
  } else if(opts && (opts.focusFullRegion || opts.focusModeSwitch) &&
            map){
    var r = fullRectFor(groupId, map.code);
    if(r) msg.focusRect = { left:r.left, top:r.top,
                            width:r.width, height:r.height };
  } else if(atlosViewByGroup[groupId] && atlosGroup !== groupId){
    msg.view = atlosViewByGroup[groupId];
  }
  atlosGroup = groupId;
  if(atlosReady) atlosPost(msg);
  else atlosPendingInit = msg;
}
function atlosSync(){
  if(!atlosReady || !atlosGroup || !atlosActive()) return;
  var payload = atlosPayload(atlosGroup);
  payload.type = "ef-atlos:update";
  atlosPost(payload);
}
function atlosShow(groupId, map, opts){
  if(!atlosFrame) return;
  atlosFrame.hidden = false;
  if(!atlosFrame.getAttribute("src"))
    atlosFrame.setAttribute("src", "atlos/");
  atlosInit(groupId, map, opts);
  window.setTimeout(function(){
    atlosPost({ type:"ef-atlos:resize" });
  }, 60);
}
function atlosHide(){
  if(atlosFrame) atlosFrame.hidden = true;
}
window.addEventListener("message", function(e){
  if(e.origin !== window.location.origin) return;
  var msg = e.data;
  if(!msg || typeof msg.type !== "string" ||
     msg.type.indexOf("ef-atlos:") !== 0) return;
  if(msg.type === "ef-atlos:ready"){
    atlosReady = true;
    if(atlosPendingInit){
      atlosPost(atlosPendingInit);
      atlosPendingInit = null;
    }
    return;
  }
  if(msg.type === "ef-atlos:view"){
    if(msg.group && msg.view)
      atlosViewByGroup[msg.group] = msg.view;
    return;
  }
  if(!atlosActive()) return;
  if(msg.type === "ef-atlos:zone"){
    var shape = null;
    if(typeof WULING_CITY_ZONES !== "undefined"){
      WULING_CITY_ZONES.forEach(function(sh){
        if(sh.zoneId === msg.zoneId &&
           (sh.map || "map02lv002") === msg.mapCode) shape = sh;
      });
    }
    if(!shape || !shape.tracks.length) return;
    var found = findMap(shape.map || "map02lv002");
    if(found && (!viewing.map ||
                 viewing.map.code !== found.map.code)){
      viewing.group = "wuling";
      viewing.map = found.map;
      renderPicker();
    }
    /* same zone/track already playing: applySelection keeps the
       deck running from the same position, no restart */
    applySelection(state.region, shape.tracks[0], true,
      (shape.area || "武陵城") + " · " + (shape.note || shape.name),
      shape.zoneId);
    atlosSync();
  } else if(msg.type === "ef-atlos:region"){
    if(msg.group && msg.code)
      focusFullMapRegion(msg.group, msg.code,
                         { focus:true, scrollTracks:true });
  } else if(msg.type === "ef-atlos:jump"){
    jumpTo({ target:msg.target, dir:msg.direction || "right",
             name:msg.targetArea || msg.text });
  }
  /* ef-atlos:unknown / inited / error: no playback change */
});

