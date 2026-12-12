package com.financetracker.ai;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;

class NvidiaClientTest {

    @Test
    void modelConstantMatchesNvidiaInstruct() {
        assertEquals("meta/llama-3.3-70b-instruct", NvidiaClient.NVIDIA_MODEL);
    }
}
