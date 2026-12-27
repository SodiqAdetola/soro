// @ts-check
// `soro/no-raw-colors` (T215; spec SC-027; constitution Principle X). UI code takes every colour
// from the generated theme through useTheme(). It must not contain a raw colour value (hex,
// rgb(), rgba(), hsl(), hsla() or a CSS named colour), and must not import raw tokens
// (docs/design/tokens.json, or the old frontend/src/ui/tokens.ts). `transparent` is allowed.

const HEX = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{4}|[0-9a-f]{3})(?![0-9a-z])/i;
const FUNC = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\s*\(/i;

// CSS Color Module Level 4 named colours (plus currentcolor), minus `transparent`.
const NAMED = new Set(
  (
    'aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue ' +
    'blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk ' +
    'crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki ' +
    'darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen ' +
    'darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue ' +
    'dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite ' +
    'gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki ' +
    'lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan ' +
    'lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen ' +
    'lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen ' +
    'magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen ' +
    'mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream ' +
    'mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid ' +
    'palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum ' +
    'powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown ' +
    'seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen ' +
    'steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow ' +
    'yellowgreen currentcolor'
  ).split(' '),
);

const RAW_TOKENS = /(?:^|\/)(?:tokens\.json|ui\/tokens(?:\.ts)?|\.\/tokens(?:\.ts)?)$/;

/** @param {string} s */
function isRawColour(s) {
  return HEX.test(s) || FUNC.test(s) || NAMED.has(s.trim().toLowerCase());
}

/** @type {import('eslint').Rule.RuleModule} */
const noRawColors = {
  meta: {
    type: 'problem',
    docs: { description: 'Disallow raw colour values and raw token imports in UI code.' },
    schema: [],
    messages: {
      raw: 'Raw colour value "{{value}}". Use a semantic token from useTheme() (docs/design/README.md).',
      tokens:
        'Import the theme through useTheme() (frontend/src/ui/theme.tsx), not raw tokens ("{{source}}").',
    },
  },
  create(context) {
    /** @param {import('estree').Node} node @param {string} value */
    const check = (node, value) => {
      if (isRawColour(value)) context.report({ node, messageId: 'raw', data: { value } });
    };
    /** @param {any} node */
    const checkImport = (node) => {
      const source = node.source?.value;
      if (typeof source === 'string' && RAW_TOKENS.test(source)) {
        context.report({ node, messageId: 'tokens', data: { source } });
      }
    };
    return {
      Literal(node) {
        if (
          node.parent?.type === 'ImportDeclaration' ||
          node.parent?.type === 'ExportAllDeclaration'
        )
          return;
        if (node.parent?.type === 'ExportNamedDeclaration') return;
        if (typeof node.value === 'string') check(node, node.value);
      },
      TemplateLiteral(node) {
        const text = node.quasis.map((q) => q.value.cooked ?? q.value.raw).join(' ');
        if (HEX.test(text) || FUNC.test(text)) check(node, text);
      },
      ImportDeclaration: checkImport,
      ExportAllDeclaration: checkImport,
      ExportNamedDeclaration: checkImport,
    };
  },
};

export default { rules: { 'no-raw-colors': noRawColors } };
