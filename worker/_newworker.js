import { resolveRoute } from "../engine/router.js";
import { logEvent } from "./utils/logger.js";

import { scoreSignals } from "../engine/intentScorer.js";
import { getIntentStage } from "../engine/activationRules.js";
import { resolveAction } from "../engine/actionMap.js";

import { mintFormHTML } from "./templates/mintForm.js";
import * as Renderer from "../src/renderer/index.js";

/* ----------------------------------
   SESSION
---------------------------------- */
function getSessionId(request) {
    const cookie = request.headers.get("cookie") || "";
    const match = cookie.match(/mintsid=([^;]+)/);
    return match ? match[1] : crypto.randomUUID();
}

/* ----------------------------------
   WORKER
---------------------------------- */
export default {
    async fetch(request, env, ctx) {
        env.RENDERER = Renderer;

        const url = new URL(request.url);
        const sessionId = getSessionId(request);

        /* ----------------------------------
           STATIC INTAKE ARTIFACT
           (compiled form)
        ---------------------------------- */
        if (url.pathname === "/mint-form.html") {
            return new Response(mintFormHTML(), {
                headers: {
                    "Content-Type": "text/html",
                    "Cache-Control": "no-store"
                }
            });
        }

        /* ----------------------------------
           FORM SUBMISSION (TERMINAL)
        ---------------------------------- */
        if (url.pathname === "/__mint_outcome" && request.method === "POST") {
            const body = await request.json();

            await env.ACTION_E_LOG.put(
                `terminal:${sessionId}`,
                JSON.stringify({
                    status: "converted",
                    ts: Date.now(),
                    meta: body.meta || {}
                })
            );

            await env.ACTION_E_LOG.put(
                `lead:${sessionId}`,
                JSON.stringify({
                    session_id: sessionId,
                    ...body.meta,
                    ts: Date.now()
                })
            );

            return new Response("ok", { status: 200 });
        }

        /* ----------------------------------
           ROUTE + PERSONA
        ---------------------------------- */
        let persona =
            url.searchParams.get("p") ||
            request.headers.get("x-persona") ||
            "default";

        const match = resolveRoute(url.pathname, persona);
        if (!match) return new Response("Not Found", { status: 404 });

        if (match.props?.persona?.id) {
            persona = match.props.persona.id;
        }

        /* ----------------------------------
           FORM-FREE SIGNAL
        ---------------------------------- */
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
        console.log("signal", signal)

        ctx.waitUntil(logEvent(env, signal));

        /* ----------------------------------
           READ SEMANTIC MEMORY
        ---------------------------------- */
        const signals = [];
        const signalList = await env.ACTION_E_LOG.list({
            prefix: `signal:${sessionId}:`
        });

        for (const k of signalList.keys) {
            const v = await env.ACTION_E_LOG.get(k.name);
            if (v) signals.push(JSON.parse(v));
        }

        /* ----------------------------------
           INTENT COMPILATION
           (compiler owns meaning)
        ---------------------------------- */
        const intentScore = scoreSignals(signals);
        const intentStage = getIntentStage(intentScore);

        /* ----------------------------------
           ACTION CANDIDATE
           (no UI yet)
        ---------------------------------- */
        const actionCandidate = resolveAction({
            stage: intentStage,
            persona,
            practice: signal.practice
        });

        /* ----------------------------------
           TERMINAL GUARD
        ---------------------------------- */
        const terminal = await env.ACTION_E_LOG.get(`terminal:${sessionId}`);

        /* ----------------------------------
           CTA PERMISSION
           (runtime decision)
        ---------------------------------- */
        let ctaAction = "NONE";

        if (!terminal && actionCandidate !== "NO_ACTION") {
            ctaAction = actionCandidate;
        }

        /* ----------------------------------
           RENDER (PASSIVE UI)
        ---------------------------------- */
        const html = await env.RENDERER.render(
            match.component,
            {
                ...match.props,
                __mintAction: ctaAction
            }
        );

        return new Response(html, {
            headers: {
                "Content-Type": "text/html",
                "Set-Cookie": `mintsid=${sessionId}; Path=/; HttpOnly`,
                "X-Mint-Action": ctaAction,
                "Cache-Control": "public, max-age=120"
            }
        });
    }
};
