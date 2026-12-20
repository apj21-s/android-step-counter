package com.arco.stride;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

/** Version comparison for in-app updates: numbers part by part, not as text. */
public class UpdaterTest {
    @Test public void comparesVersionsAsNumbers() {
        assertTrue(Updater.newer("3.16", "3.15"));
        assertTrue(Updater.newer("3.10", "3.9"));
        assertTrue(Updater.newer("v4.0", "3.99"));
        assertTrue(Updater.newer("3.15.1", "3.15"));
        assertFalse(Updater.newer("3.15", "3.15"));
        assertFalse(Updater.newer("3.9", "3.10"));
        assertFalse(Updater.newer("", "3.15"));
    }
}
