export const runtime = 'nodejs';

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

const receiptSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          name: { type: 'string' },
          quantity: { type: ['string', 'null'] },
          unit_price: { type: ['integer', 'null'] },
        },
        required: ['name', 'quantity', 'unit_price'],
      },
    },
  },
  required: ['items'],
};

function extractOutputText(response) {
  if (response.output_text) return response.output_text;
  return (response.output || [])
    .flatMap(item => item.content || [])
    .filter(part => part.type === 'output_text' && part.text)
    .map(part => part.text)
    .join('\n');
}

export async function POST(request) {
  const apiKey = process.env.OPENAI_API_KEY || process.env.openai_api_key;
  if (!apiKey) {
    return Response.json({ error: 'OPENAI_API_KEY is not configured.' }, { status: 500 });
  }

  const formData = await request.formData();
  const file = formData.get('receipt');
  if (!file || typeof file === 'string') {
    return Response.json({ error: '영수증 이미지가 필요합니다.' }, { status: 400 });
  }
  if (!IMAGE_TYPES.has(file.type)) {
    return Response.json({ error: 'JPG, PNG, WEBP 이미지만 업로드할 수 있습니다.' }, { status: 400 });
  }
  if (file.size > MAX_FILE_SIZE) {
    return Response.json({ error: '이미지는 10MB 이하만 업로드할 수 있습니다.' }, { status: 400 });
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const imageUrl = `data:${file.type};base64,${buffer.toString('base64')}`;

  let openaiRes;
  try {
    openaiRes = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: process.env.OPENAI_RECEIPT_MODEL || 'gpt-5.4-mini',
        input: [{
          role: 'user',
          content: [
            {
              type: 'input_text',
              text: [
                '한국어 영수증 이미지에서 실제 구매 항목만 추출해 주세요.',
                '상품명, 수량, 최종 라인 금액을 반환합니다.',
                '금액은 단가가 아니라 영수증 오른쪽 끝에 있는 해당 상품 줄의 최종 지출 금액입니다.',
                '수량이 2개 이상이면 단가가 아닌 수량과 단가를 곱한 라인 합계 금액을 사용하세요.',
                '합계, 소계, 과세, 면세, 부가세, 쿠폰, 할인, CPN, IRC, 결제수단, 승인번호, 매장 정보는 제외하세요.',
                '금액 옆에 -T처럼 마이너스 표시가 있거나 CPN/IRC 구역에 있는 할인 라인은 상품으로 보지 마세요.',
                '수량이 보이지 않으면 null, 금액이 불명확하면 null로 두세요.',
                '금액은 쉼표와 원 표시를 제거한 정수로 반환하세요.',
              ].join(' '),
            },
            { type: 'input_image', image_url: imageUrl, detail: 'high' },
          ],
        }],
        text: {
          format: {
            type: 'json_schema',
            name: 'receipt_scan',
            strict: true,
            schema: receiptSchema,
          },
        },
      }),
    });
  } catch {
    return Response.json({ error: 'OpenAI API에 연결하지 못했습니다.' }, { status: 502 });
  }

  const payload = await openaiRes.json();
  if (!openaiRes.ok) {
    return Response.json({
      error: payload.error?.message || '영수증 스캔에 실패했습니다.',
    }, { status: openaiRes.status });
  }

  const outputText = extractOutputText(payload);
  let parsed;
  try {
    parsed = JSON.parse(outputText);
  } catch {
    return Response.json({ error: '영수증 결과를 해석하지 못했습니다.' }, { status: 502 });
  }

  const items = (parsed.items || [])
    .map(item => ({
      name: String(item.name || '').trim(),
      quantity: item.quantity ? String(item.quantity).trim() : null,
      unit_price: Number.isInteger(item.unit_price) ? item.unit_price : null,
    }))
    .filter(item => item.name && !/쿠폰|할인|CPN|IRC/i.test(item.name));

  return Response.json({ items });
}
