// PostHog visit analytics, cookieless: no cookies, no local or session storage, no session replay, no autocapture.
// PostHog counts unique visitors with a daily server-side hash instead of an identifier stored in the browser.
(function(){
 var el=document.currentScript;var key=el&&el.dataset.key;var host=el&&el.dataset.host;
 // Only the live site reports, so local builds, deploy previews, and test runs never reach the numbers.
 if(!key||!host||location.hostname!=='meetbookish.com')return;
 // What a reader types into site search stays on this site: the q parameter is removed from every address sent.
 function clean(v){if(typeof v!=='string'||v.indexOf('q=')<0)return v;try{var u=new URL(v);u.searchParams.delete('q');return u.href;}catch(e){return v;}}
 function walk(o,d){for(var k in o){var v=o[k];if(typeof v==='string'){if(/url$|referrer$/i.test(k))o[k]=clean(v);}else if(v&&typeof v==='object'&&d<2)walk(v,d+1);}}
 function scrub(ev){if(ev&&ev.properties)walk(ev.properties,0);return ev;}
 function go(){
 !function(t,e){var o,n,p,r;e.__SV||(window.posthog=e,e._i=[],e.init=function(i,s,a){function g(t,e){var o=e.split(".");2==o.length&&(t=t[o[0]],e=o[1]),t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}}(p=t.createElement("script")).type="text/javascript",p.crossOrigin="anonymous",p.async=!0,p.src=s.api_host.replace(".i.posthog.com","-assets.i.posthog.com")+"/static/array.js",(r=t.getElementsByTagName("script")[0]).parentNode.insertBefore(p,r);var u=e;for(void 0!==a?u=e[a]=[]:a="posthog",u.people=u.people||[],o="init capture register register_once unregister opt_in_capturing opt_out_capturing has_opted_out_capturing".split(" "),n=0;n<o.length;n++)g(u,o[n]);e._i.push([i,s,a])},e.__SV=1)}(document,window.posthog||[]);
 window.posthog.init(key,{api_host:host,cookieless_mode:'always',person_profiles:'identified_only',capture_pageview:true,capture_pageleave:true,autocapture:false,capture_dead_clicks:false,rageclick:false,disable_session_recording:true,disable_surveys:true,capture_exceptions:false,capture_heatmaps:false,enable_heatmaps:false,capture_performance:{web_vitals:false,network_timing:false},before_send:scrub});
 window.posthog.register(Object.assign({site:'meetbookish.com'}, /\/lunair(?:\/|$)/.test(location.pathname)?{section:'lunair'}:{}));
 }
 // Load after the page has painted so analytics never delays the first screen.
 if(document.readyState==='complete')go();else window.addEventListener('load',go,{once:true});
})();
