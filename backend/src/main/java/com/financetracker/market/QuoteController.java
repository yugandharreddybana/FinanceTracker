package com.financetracker.market;

import com.financetracker.security.SsrfGuard;
import com.financetracker.util.Guards;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.reactive.function.client.WebClient;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.Map;

@RestController
@RequestMapping("/api/investment")
public class QuoteController {

    private static final Map<String, double[]> NSE_MOCK = Map.ofEntries(
            Map.entry("RELIANCE", new double[]{2921.45, 1.2}),
            Map.entry("TCS", new double[]{3712.80, -0.5}),
            Map.entry("INFY", new double[]{1689.30, 0.8}),
            Map.entry("HDFCBANK", new double[]{1723.55, 1.5}),
            Map.entry("ICICIBANK", new double[]{1301.20, -1.1}),
            Map.entry("WIPRO", new double[]{293.75, 0.6}),
            Map.entry("TATAMOTORS", new double[]{913.60, 2.3}),
            Map.entry("BAJFINANCE", new double[]{6812.40, -0.9}),
            Map.entry("SBIN", new double[]{782.15, 1.8}),
            Map.entry("AXISBANK", new double[]{1098.90, 0.4}),
            Map.entry("KOTAKBANK", new double[]{1756.70, -0.3}),
            Map.entry("MARUTI", new double[]{11842.30, 1.1}),
            Map.entry("SUNPHARMA", new double[]{1612.45, 0.7}),
            Map.entry("HCLTECH", new double[]{1823.60, -0.6}),
            Map.entry("LT", new double[]{3789.20, 1.4}),
            Map.entry("TATASTEEL", new double[]{154.30, 2.1}),
            Map.entry("ITC", new double[]{455.60, 0.9}),
            Map.entry("NIFTYBEES", new double[]{248.40, 0.5}),
            Map.entry("BANKBEES", new double[]{521.30, 1.0})
    );

    private final String apiKey;
    private final Environment environment;
    private final WebClient webClient;

    public QuoteController(
            @Value("${ALPHA_VANTAGE_API_KEY:}") String apiKey,
            Environment environment) {
        this.apiKey = apiKey == null ? "" : apiKey.trim();
        this.environment = environment;
        this.webClient = WebClient.builder().build();
    }

    @GetMapping("/stock/{symbol}")
    public Map<String, Object> quote(
            @PathVariable String symbol,
            @RequestHeader("X-User-Id") String userId) {
        Guards.requireUser(userId);
        if (symbol == null || !symbol.matches("^[A-Za-z0-9]{1,20}$")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid symbol format");
        }
        String upper = symbol.toUpperCase();
        boolean isDev = Arrays.asList(environment.getActiveProfiles()).contains("dev");

        if (apiKey.isBlank()) {
            if (!isDev) {
                throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Market data is not configured");
            }
            double[] mock = NSE_MOCK.get(upper);
            if (mock == null) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND,
                        "Stock not found in local data. Configure ALPHA_VANTAGE_API_KEY for live prices.");
            }
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("symbol", upper);
            out.put("price", scale4(mock[0]));
            out.put("change24h", mock[1]);
            out.put("lastUpdated", Instant.now().toString());
            out.put("currency", "INR");
            return out;
        }

        String url = "https://www.alphavantage.co/query?function=GLOBAL_QUOTE&symbol="
                + upper + "&apikey=" + apiKey;
        if (!SsrfGuard.allow("https://www.alphavantage.co/query")) {
            throw new IllegalArgumentException("URL rejected by SsrfGuard");
        }
        @SuppressWarnings("unchecked")
        Map<String, Object> data = webClient.get()
                .uri(url)
                .retrieve()
                .bodyToMono(Map.class)
                .block();
        if (data != null && data.get("Note") != null) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "API rate limit reached. Please try again later.");
        }
        Object quoteObj = data == null ? null : data.get("Global Quote");
        if (!(quoteObj instanceof Map<?, ?> quote) || quote.get("05. price") == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Stock not found");
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("symbol", String.valueOf(quote.get("01. symbol")));
        out.put("price", scale4(quote.get("05. price")));
        String change = String.valueOf(quote.get("10. change percent")).replace("%", "");
        out.put("change24h", Double.parseDouble(change));
        out.put("lastUpdated", Instant.now().toString());
        return out;
    }

    private static String scale4(Object value) {
        return new BigDecimal(String.valueOf(value)).setScale(4, RoundingMode.HALF_EVEN).toPlainString();
    }
}
