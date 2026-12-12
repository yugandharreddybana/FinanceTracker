package com.financetracker.config;

import com.fasterxml.jackson.core.JsonGenerator;
import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.core.JsonToken;
import com.fasterxml.jackson.databind.DeserializationContext;
import com.fasterxml.jackson.databind.JsonDeserializer;
import com.fasterxml.jackson.databind.JsonSerializer;
import com.fasterxml.jackson.databind.SerializerProvider;
import com.financetracker.money.MoneyFormatException;
import com.financetracker.money.MoneyStrings;

import java.io.IOException;
import java.math.BigDecimal;
import java.util.Map;

/**
 * Field-scoped money codec. Not a global BigDecimal module, so {@code confidence}
 * stays a JSON number.
 */
public final class MoneyJacksonConfig {
    public static final String MONEY_TOKEN = "Money must be a decimal string";
    public static final String MONEY_OVERFLOW = "Amount exceeds NUMERIC(18,4)";

    private MoneyJacksonConfig() {}

    public static final class MoneySerializer extends ScaledSerializer {
        public MoneySerializer() { super(4); }
    }

    public static final class MoneyDeserializer extends ScaledDeserializer {
        public MoneyDeserializer() { super(4, 14, MONEY_OVERFLOW); }
    }

    public static final class QuantitySerializer extends ScaledSerializer {
        public QuantitySerializer() { super(6); }
    }

    public static final class QuantityDeserializer extends ScaledDeserializer {
        public QuantityDeserializer() { super(6, 12, "Amount exceeds NUMERIC(18,6)"); }
    }

    public static final class RateSerializer extends ScaledSerializer {
        public RateSerializer() { super(6); }
    }

    public static final class RateDeserializer extends ScaledDeserializer {
        public RateDeserializer() { super(6, 3, "Amount exceeds NUMERIC(9,6)"); }
    }

    /** Outer key is currency, inner key is category, value is money. */
    public static final class CategoryMoneySerializer extends JsonSerializer<Map<String, Map<String, BigDecimal>>> {
        @Override
        public void serialize(Map<String, Map<String, BigDecimal>> value, JsonGenerator gen, SerializerProvider serializers)
            throws IOException {
            gen.writeStartObject();
            if (value != null) {
                for (Map.Entry<String, Map<String, BigDecimal>> currency : value.entrySet()) {
                    gen.writeFieldName(currency.getKey());
                    gen.writeStartObject();
                    if (currency.getValue() != null) {
                        for (Map.Entry<String, BigDecimal> category : currency.getValue().entrySet()) {
                            gen.writeFieldName(category.getKey());
                            if (category.getValue() == null) {
                                gen.writeNull();
                            } else {
                                gen.writeString(MoneyStrings.plain(category.getValue(), 4));
                            }
                        }
                    }
                    gen.writeEndObject();
                }
            }
            gen.writeEndObject();
        }
    }

    public abstract static class ScaledSerializer extends JsonSerializer<BigDecimal> {
        private final int scale;

        protected ScaledSerializer(int scale) {
            this.scale = scale;
        }

        @Override
        public void serialize(BigDecimal value, JsonGenerator gen, SerializerProvider serializers) throws IOException {
            if (value == null) {
                gen.writeNull();
                return;
            }
            gen.writeString(MoneyStrings.plain(value, scale));
        }
    }

    public abstract static class ScaledDeserializer extends JsonDeserializer<BigDecimal> {
        private final int scale;
        private final int maxIntegerDigits;
        private final String overflowMessage;

        protected ScaledDeserializer(int scale, int maxIntegerDigits, String overflowMessage) {
            this.scale = scale;
            this.maxIntegerDigits = maxIntegerDigits;
            this.overflowMessage = overflowMessage;
        }

        @Override
        public BigDecimal deserialize(JsonParser parser, DeserializationContext ctxt) throws IOException {
            JsonToken token = parser.currentToken();
            if (token == JsonToken.VALUE_NULL) {
                return null;
            }
            BigDecimal raw;
            if (token == JsonToken.VALUE_STRING) {
                String text = parser.getText() == null ? "" : parser.getText().trim();
                if (text.isEmpty() || isNonFinite(text)) {
                    throw new MoneyFormatException(MONEY_TOKEN);
                }
                try {
                    raw = new BigDecimal(text);
                } catch (NumberFormatException ex) {
                    throw new MoneyFormatException(MONEY_TOKEN);
                }
            } else if (token == JsonToken.VALUE_NUMBER_INT || token == JsonToken.VALUE_NUMBER_FLOAT) {
                // ponytail: numeric JSON tokens accepted until Phase 2.1, when Playwright sends strings.
                // Ceiling: one release of dual input; then reject VALUE_NUMBER_* here.
                raw = parser.getDecimalValue();
            } else {
                throw new MoneyFormatException(MONEY_TOKEN);
            }
            return MoneyStrings.fit(raw, scale, maxIntegerDigits, overflowMessage);
        }

        private static boolean isNonFinite(String text) {
            return "NaN".equalsIgnoreCase(text)
                || "Infinity".equalsIgnoreCase(text)
                || "+Infinity".equalsIgnoreCase(text)
                || "-Infinity".equalsIgnoreCase(text);
        }
    }
}
