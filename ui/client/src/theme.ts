import { createTheme, defaultVariantColorsResolver, parseThemeColor } from '@mantine/core';

// Stock Mantine theme; the app's own branding comes later.
export const theme = createTheme({
  cursorType: 'pointer',
  // dark text on light fills such as orange, like the old warning buttons
  autoContrast: true,
  // light/subtle variants keep their colour in dark mode (stock: a near-white tint)
  variantColorResolver: (input) => {
    const colors = defaultVariantColorsResolver(input);
    const parsed = parseThemeColor({
      color: input.color ?? input.theme.primaryColor,
      theme: input.theme,
    });
    if (
      (input.variant === 'light' || input.variant === 'subtle') &&
      parsed.isThemeColor &&
      parsed.color !== 'gray' &&
      parsed.color !== 'dark'
    ) {
      return { ...colors, color: `var(--mantine-color-${parsed.color}-text)` };
    }
    return colors;
  },
});
