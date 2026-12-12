package com.financetracker.controller;

import com.financetracker.ledger.JournalEntryDto;
import com.financetracker.ledger.JournalService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/finance/journal")
@RequiredArgsConstructor
public class JournalController {
    private static final String ID_PATTERN = "^[A-Za-z0-9._-]{1,100}$";

    private final JournalService journalService;

    @GetMapping
    public Map<String, List<JournalEntryDto>> list(
            @RequestHeader("X-User-Id") String userId,
            @RequestParam(value = "limit", required = false) Integer limit) {
        int resolved = limit == null ? 50 : limit;
        if (resolved < 1 || resolved > 200) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "limit must be 1..200");
        }
        return Map.of("entries", journalService.listForUser(userId, resolved));
    }

    @GetMapping("/{id}")
    public JournalEntryDto get(
            @RequestHeader("X-User-Id") String userId,
            @PathVariable String id) {
        if (id == null || !id.matches(ID_PATTERN)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "invalid journal id");
        }
        return journalService.getForUser(userId, id);
    }
}
