package com.financetracker.money;

import java.math.BigDecimal;
import java.math.RoundingMode;

public final class MoneyStrings {
    private MoneyStrings() {}

    /** Null in, null out. Scale is applied with half-even rounding and plain (never exponent) text. */
    public static String plain(BigDecimal value, int scale) {
        if (value == null) {
            return null;
        }
        return value.setScale(scale, RoundingMode.HALF_EVEN).toPlainString();
    }

    /**
     * Scale, then reject values that still do not fit the SQL precision.
     * Integer digits are {@code precision - scale} after the half-even scale is fixed.
     */
    public static BigDecimal fit(BigDecimal value, int scale, int maxIntegerDigits, String overflowMessage) {
        if (value == null) {
            return null;
        }
        BigDecimal scaled = value.setScale(scale, RoundingMode.HALF_EVEN);
        int integerDigits = scaled.precision() - scaled.scale();
        if (integerDigits < 0) {
            integerDigits = 0;
        }
        if (integerDigits > maxIntegerDigits) {
            throw new MoneyFormatException(overflowMessage);
        }
        return scaled;
    }

    /**
     * Mirrors {@code scale(trim_scale(quantity)) > 6}. Trailing zeros from NUMERIC(15,8)
     * do not count; a significant 7th fractional digit does.
     */
    public static boolean quantityScaleExceeds(BigDecimal quantity) {
        if (quantity == null) {
            return false;
        }
        return quantity.stripTrailingZeros().scale() > 6;
    }
}
