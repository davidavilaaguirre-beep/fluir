/* ═══════════════════════════════════════════════════════════════
   Fluir — proxy de extracción con IA (Cloudflare Worker)

   Recibe texto o la foto de un ticket/cuenta y usa Claude (visión +
   salida estructurada) para extraer {tipo, monto, concepto, categoría,
   confianza}. La API key vive aquí como secreto — nunca en la página.

   Deploy: subir vía API de Cloudflare; secreto ANTHROPIC_API_KEY.
   Variables: MODEL (opcional, default claude-opus-4-8).
   ═══════════════════════════════════════════════════════════════ */

const ALLOWED_ORIGINS = [
  'https://davidavilaaguirre-beep.github.io',
  'http://localhost:4173',
];

const CATS = ['Comida fuera', 'Transporte', 'Hogar', 'Salud', 'Personal'];

const SCHEMA = {
  type: 'object',
  properties: {
    tipo: { type: 'string', enum: ['gasto', 'ingreso'] },
    amount: {
      anyOf: [{ type: 'number' }, { type: 'null' }],
      description: 'Monto total en MXN. El TOTAL final del ticket (no subtotal). null si no hay monto legible.',
    },
    concept: {
      type: 'string',
      description: 'Concepto corto y legible, ej. "Café con leche" o el nombre del comercio del ticket.',
    },
    category: {
      anyOf: [{ type: 'string', enum: CATS }, { type: 'null' }],
      description: 'Categoría del gasto. null solo si es ingreso o no hay ninguna pista.',
    },
    category_confidence: {
      type: 'string',
      enum: ['alta', 'baja'],
      description: 'baja si la categoría es una suposición razonable pero ambigua (ej. farmacia, tienda de conveniencia).',
    },
    fecha: {
      anyOf: [{ type: 'string' }, { type: 'null' }],
      description: 'Fecha del ticket en formato YYYY-MM-DD si es visible y distinta de hoy; si no, null.',
    },
  },
  required: ['tipo', 'amount', 'concept', 'category', 'category_confidence', 'fecha'],
  additionalProperties: false,
};

const SYSTEM = `Eres el extractor de movimientos de Fluir, una app de presupuesto personal en México (MXN, español).
Recibes un texto libre o la foto de un ticket, recibo o cuenta escrita a mano, y extraes UN movimiento.

Reglas:
- Clasifica por TIPO de gasto, nunca por establecimiento: un OXXO puede ser Comida fuera, Transporte u Hogar según lo comprado. Usa los artículos del ticket, la hora y el monto como evidencia.
- Categorías permitidas: ${CATS.join(', ')}. Nada más.
- "Comida fuera" = restaurantes, cafés, antojitos. Súper/despensa es Hogar.
- Si el usuario tiene reglas aprendidas (se incluyen en el mensaje), tienen prioridad absoluta.
- category_confidence "baja" cuando dudarías: farmacias, tiendas departamentales, conceptos ambiguos. La app hará UNA pregunta al usuario en ese caso — es mejor confianza baja honesta que una suposición segura y equivocada.
- En fotos: usa el TOTAL final (no subtotal, no efectivo/cambio). En cuentas a mano, suma si hay varios renglones y es claramente una sola cuenta.
- El concepto debe ser corto y útil ("Tacos El Güero", no "COMPROBANTE DE VENTA #4821").`;

function cors(origin) {
  return {
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
  };
}

function json(body, status, headers) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const h = cors(origin);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    if (request.method !== 'POST') return json({ ok: false, error: 'solo POST' }, 405, h);

    let body;
    try { body = await request.json(); } catch { return json({ ok: false, error: 'JSON inválido' }, 400, h); }

    const { kind, text, image, reglas } = body || {};
    if (kind !== 'texto' && kind !== 'foto') return json({ ok: false, error: 'kind debe ser texto|foto' }, 400, h);
    if (kind === 'texto' && (typeof text !== 'string' || !text.trim() || text.length > 2000))
      return json({ ok: false, error: 'texto faltante o demasiado largo' }, 400, h);
    if (kind === 'foto' && (!image || typeof image.data !== 'string' || image.data.length > 7_000_000))
      return json({ ok: false, error: 'imagen faltante o demasiado grande' }, 400, h);

    const reglasTxt = reglas && Object.keys(reglas).length
      ? 'Reglas aprendidas del usuario (prioridad absoluta): ' +
        Object.entries(reglas).slice(0, 50).map(([w, c]) => `"${w}" → ${c}`).join('; ')
      : 'El usuario aún no tiene reglas aprendidas.';

    const content = kind === 'foto'
      ? [
          {
            type: 'image',
            source: {
              type: 'base64',
              media_type: image.media_type === 'image/png' ? 'image/png' : 'image/jpeg',
              data: image.data,
            },
          },
          { type: 'text', text: `Extrae el movimiento de esta foto (ticket, recibo o cuenta a mano).\n${reglasTxt}` },
        ]
      : [{ type: 'text', text: `Extrae el movimiento de este texto: "${text.trim()}"\n${reglasTxt}` }];

    const req = {
      model: env.MODEL || 'claude-opus-4-8',
      max_tokens: 1024,
      system: SYSTEM,
      output_config: {
        format: { type: 'json_schema', schema: SCHEMA },
      },
      messages: [{ role: 'user', content }],
    };

    let resp;
    try {
      resp = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': env.ANTHROPIC_API_KEY,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify(req),
        signal: AbortSignal.timeout(45_000),
      });
    } catch (e) {
      return json({ ok: false, error: 'no se pudo contactar a la IA' }, 502, h);
    }

    if (!resp.ok) {
      const detail = await resp.text().catch(() => '');
      // no filtrar detalles internos al cliente; log para depurar
      console.error('anthropic error', resp.status, detail.slice(0, 500));
      const msg = resp.status === 429 ? 'la IA está saturada, intenta de nuevo'
        : resp.status === 401 ? 'API key inválida en el proxy'
        : 'error de la IA';
      return json({ ok: false, error: msg }, 502, h);
    }

    const data = await resp.json();
    if (data.stop_reason === 'refusal') return json({ ok: false, error: 'la IA no pudo procesar este contenido' }, 422, h);
    const textBlock = (data.content || []).find(b => b.type === 'text');
    if (!textBlock) return json({ ok: false, error: 'respuesta vacía de la IA' }, 502, h);

    let extracted;
    try { extracted = JSON.parse(textBlock.text); } catch {
      return json({ ok: false, error: 'la IA no devolvió JSON válido' }, 502, h);
    }

    return json({ ok: true, r: extracted, model: data.model }, 200, h);
  },
};
