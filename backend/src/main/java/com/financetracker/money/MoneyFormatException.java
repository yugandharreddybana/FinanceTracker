package com.financetracker.money;

/** Client-facing money parse failure. The message is the response `error` string. */
public class MoneyFormatException extends RuntimeException {
    public MoneyFormatException(String message) {
        super(message);
    }
}
