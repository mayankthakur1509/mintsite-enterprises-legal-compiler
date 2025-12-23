// import { resolveRoute } from "../engine/router";
// import { logEvent } from "./utils/logger.js";

// export default {
//   async fetch(request, env, ctx) {
//     const url = new URL(request.url);

//     // 1) Persona detection
//     const persona =
//       url.searchParams.get("p") ||
//       request.headers.get("x-persona") ||
//       "default";

//     // 2) Route resolution
//     const match = resolveRoute(url.pathname, persona);

//     if (!match) {
//       return new Response("Not Found", { status: 404 });
//     }

//     // 3) Log visit
//     ctx.waitUntil(
//       logEvent(env, {
//         type: "page_visit",
//         route: url.pathname,
//         persona,
//         ts: Date.now()
//       })
//     );

//     // 4) Render
//     const html = await env.RENDERER.render(match.component, match.props);

//     return new Response(html, {
//       headers: {
//         "Content-Type": "text/html",
//         "Cache-Control": "public, max-age=120"
//       }
//     });
//   }
// };


import { resolveRoute } from "../engine/router.js";
import { logEvent } from "./utils/logger.js";
import { scoreSignals } from "../engine/intentScorer.js";
import { getIntentStage } from "../engine/activationRules.js";
import { resolveAction } from "../engine/actionMap.js";
import { executeAction } from "../engine/actionExecutor.js";
import { detectDrift } from "../engine/driftDetector.js";
import { applyOutcomeFeedback } from "../engine/applyOutcomeFeedback.js";
import * as Renderer from "../src/renderer/index.js";



function getSessionId(request) {
  const cookie = request.headers.get("cookie") || "";
  const match = cookie.match(/mintsid=([^;]+)/);
  if (match) return match[1];

  return crypto.randomUUID();
}

export default {

  async fetch(request, env, ctx) {
    env.RENDERER = Renderer;

    const url = new URL(request.url);
    console.log("url", url)


    // if (url.pathname === "/client.js") {
    //   return new Response(await env.ASSETS.fetch(request), {
    //     headers: { "Content-Type": "application/javascript" }
    //   });
    // }


    // form-free session & signal capture
    const sessionId = getSessionId(request);


    // 1) Persona detection
    let persona =
      url.searchParams.get("p") ||
      request.headers.get("x-persona") ||
      "default";



    // -------------------------------
    // STATIC FORM ENDPOINT
    // -------------------------------
    // if (url.pathname === "/mint-form.html") {
    //   return new Response(mintFormHTML(), {
    //     headers: {
    //       "Content-Type": "text/html",
    //       "Cache-Control": "no-store"
    //     }
    //   });
    // }


    // -------------------------------
    // STEP 4 — FORM SUBMIT FINALIZATION
    // -------------------------------
    if (url.pathname === "/__mint_outcome" && request.method === "POST") {
      const body = await request.json();
      console.log("body", body)

      await env.ACTION_E_LOG.put(
        `outcome:${sessionId}:${Date.now()}`,
        JSON.stringify({
          session_id: sessionId,
          outcome: body.outcome || "form_submitted",
          meta: body.meta || {},
          ts: Date.now(),
        })
      );

      await env.ACTION_E_LOG.put(
        `terminal:${sessionId}`,
        JSON.stringify({ status: "converted", ts: Date.now() })
      );

      await env.ACTION_E_LOG.put(
        `cooldown:${sessionId}`,
        JSON.stringify({ until: Date.now() + 1000 * 60 * 60 * 24, reason: "form_submitted" })
      );

      await env.ACTION_E_LOG.put(
        `lead:${sessionId}`,
        JSON.stringify({
          session_id: sessionId,
          name: body.meta?.name,
          email: body.meta?.email,
          lawyer: body.meta?.lawyer,
          practice: body.meta?.practice,
          persona: body.meta?.persona,
          intent_score: body.meta?.score || null,
          ts: Date.now(),
        })
      );

      return new Response("ok", { status: 200 });
    }





    // 2) Route resolution
    const match = resolveRoute(url.pathname, persona);

    if (!match) {
      return new Response("Not Found", { status: 404 });
    }

    if (match.props?.persona?.id) {
      persona = match.props.persona.id;
    }

    // -------------------------------
    // NORMALIZED FORM-FREE SIGNAL
    // -------------------------------
    const signal = {
      session_id: sessionId,
      ts: Date.now(),
      route: url.pathname,
      persona,
      component: match.component,
      lawyer: match.props?.lawyer?.id || null,
      practice: match.props?.practice?.id || null,
      signal: "page_view"
    };

    console.log("FORM-FREE SIGNAL:", signal);


    // 3) Log visit (never crash)
    // ctx.waitUntil(
    //   logEvent(env, {
    //     type: "page_visit",
    //     route: url.pathname,
    //     persona,
    //     ts: Date.now()
    //   })
    // );

    ctx.waitUntil(
      logEvent(env, signal)
    );

    // -------------------------------
    // READ SESSION SIGNALS (FORM-FREE)
    // -------------------------------
    let signals = [];

    try {
      const list = await env.ACTION_E_LOG.list({
        prefix: `signal:${sessionId}:`
      });

      for (const k of list.keys) {
        const val = await env.ACTION_E_LOG.get(k.name);
        if (val) signals.push(JSON.parse(val));
      }
    } catch (e) {
      console.warn("Signal read failed", e);
    }


    let outcomes = [];

    try {
      const list = await env.ACTION_E_LOG.list({
        prefix: `outcome:${sessionId}:`
      });

      for (const k of list.keys) {
        const val = await env.ACTION_E_LOG.get(k.name);
        if (val) outcomes.push(JSON.parse(val));
      }
    } catch (e) {
      console.warn("Outcome read failed", e);
    }




    // const intentScore = scoreSignals(signals);
    // console.log("🧠 INTENT SCORE:", intentScore);

    const baseIntent = scoreSignals(signals);
    const intentScore = applyOutcomeFeedback(baseIntent, outcomes);
    console.log("🧠 INTENT SCORE (with outcomes):", intentScore);

    const intentStage = getIntentStage(intentScore);
    console.log("🚦 INTENT STAGE:", intentStage);


    if (intentStage === "HIGH_INTENT" || intentStage === "DECISION") {
      const activationKey = `activation:${sessionId}`;

      const alreadyActivated = await env.ACTION_E_LOG.get(activationKey);
      console.log("🔥 alreadyActivated:", alreadyActivated);

      if (!alreadyActivated) {
        const activationPayload = {
          session_id: sessionId,
          stage: intentStage,
          persona,
          lawyer: signal.lawyer,
          practice: signal.practice,
          score: intentScore,
          ts: Date.now()
        };

        await env.ACTION_E_LOG.put(
          activationKey,
          JSON.stringify(activationPayload)
        );

        console.log("🔥 ACTIVATION TRIGGERED:", activationPayload);
      }
    }

    const terminal = await env.ACTION_E_LOG.get(`terminal:${sessionId}`);


    const action = resolveAction({
      stage: intentStage,
      persona,
      practice: signal.practice
    });

    console.log("🎯 NEXT ACTION:", action);


    let ctaAction = "NONE";

    if (terminal) {
      console.log("🛑 TERMINAL SESSION — CTA SUPPRESSED");
    } else if (action !== "NO_ACTION") {
      ctaAction = action;
    }


    // -------------------------------
    // ACTIVATION COOLDOWN GUARD
    // -------------------------------
    const cooldownKey = `cooldown:${sessionId}:${action}`;
    const cooldownRaw = await env.ACTION_E_LOG.get(cooldownKey);

    if (!terminal && action !== "NO_ACTION") {
      let canExecute = true;

      if (cooldownRaw) {
        const cooldown = JSON.parse(cooldownRaw);
        if (Date.now() < cooldown.until) {
          console.log("⏳ ACTIVATION SKIPPED (COOLDOWN ACTIVE):", cooldown);
          canExecute = false;
        }
      }

      if (canExecute) {
        await executeAction({ action, signal, env });

        // Set cooldown for this action
        await env.ACTION_E_LOG.put(
          cooldownKey,
          JSON.stringify({
            until: Date.now() + 1000 * 60 * 10, // 10 min
            reason: "action_executed"
          })
        );
      }
    }

    const drift = detectDrift(signals);

    if (drift) {
      console.log("🌊 INTENT DRIFT DETECTED:", drift);

      await env.ACTION_E_LOG.put(
        `outcome:${sessionId}:${Date.now()}`,
        JSON.stringify({
          session_id: sessionId,
          outcome: "ignored_cta",
          meta: { reason: "persona_drift", drift },
          ts: Date.now()
        })
      );

      // Cooldown is only for drift, separate from actions
      await env.ACTION_E_LOG.put(
        `cooldown:${sessionId}:DRIFT`,
        JSON.stringify({
          until: Date.now() + 1000 * 60 * 5, // 5 min drift cooldown
          reason: "persona_drift"
        })
      );
    }





    // 4) Render (SAFE)
    // const html = env && env.RENDERER
    //   ? await env.RENDERER.render(match.component, match.props)
    //   : renderFallback(match.component, match.props);

    // const html = await env.RENDERER.render(
    //   match.component,
    //   match.props
    // );

    const html = await env.RENDERER.render(
      match.component,
      {
        ...match.props,
        __mintAction: ctaAction   // ← THIS MUST EXIST
      }
    );

    // const appHtml = await env.RENDERER.render(match.component, {
    //   ...match.props,
    //   __mintAction: ctaAction
    // });

    // const html = `<!DOCTYPE html>
    // <html>
    //   <head>
    //     <meta charset="utf-8" />
    //     <title>MintSite</title>
    //   </head>
    //   <body>
    //     <div id="root">${appHtml}</div>

    //     <script>
    //       window.__INITIAL_PROPS__ = ${JSON.stringify({
    //   ...match.props,
    //   __mintAction: ctaAction
    // })}
    //     </script>

    //     <script type="module" src="/client.js"></script>
    //   </body>
    // </html>`;



    // let ctaAction = "NONE";

    // if (!terminal && action !== "NO_ACTION") {
    //   ctaAction = action;
    // }


    return new Response(html, {
      headers: {
        "Content-Type": "text/html",
        "Set-Cookie": `mintsid=${sessionId}; Path=/; HttpOnly`,
        "X-Mint-Action": ctaAction,        // IMPORTANT
        "Cache-Control": "public, max-age=120"
      }
    });


  }
};
