package com.financetracker.ledger;

import com.financetracker.money.MoneyStrings;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.LinkedHashMap;
import java.util.Map;

@Service
@RequiredArgsConstructor
public class CalculationService {
    public static final String DOMAIN_JOURNAL_POST = "journal_post";
    public static final String FORMULA_JOURNAL_POST_V1 = "journal_post_v1";

    private final CalculationRunRepository calculationRunRepository;

    public CalculationRun recordJournalPost(String userId, String inputsSha256, BigDecimal amt) {
        String day = LocalDate.now().format(DateTimeFormatter.BASIC_ISO_DATE);
        String id = "calc_journal_post_" + day + "_" + LedgerIds.hex8();
        String plain = MoneyStrings.plain(amt, 4);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("debit", plain);
        result.put("credit", plain);
        result.put("formula", FORMULA_JOURNAL_POST_V1);

        CalculationRun run = CalculationRun.builder()
                .id(id)
                .userId(userId)
                .domain(DOMAIN_JOURNAL_POST)
                .formulaVersion(FORMULA_JOURNAL_POST_V1)
                .inputsSha256(inputsSha256)
                .resultJson(result)
                .build();
        return calculationRunRepository.save(run);
    }
}
