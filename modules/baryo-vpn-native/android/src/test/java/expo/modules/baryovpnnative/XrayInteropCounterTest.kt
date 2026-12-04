package expo.modules.baryovpnnative

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class XrayInteropCounterTest {
  @Test
  fun acceptsExactNonNegativeCountersWithinJavaScriptSafeRange() {
    assertEquals(0L, XrayInterop.parseCounter(0L))
    assertEquals(1234L, XrayInterop.parseCounter("1234"))
    assertEquals(
      XrayInterop.MAX_EXACT_JS_COUNTER,
      XrayInterop.parseCounter(XrayInterop.MAX_EXACT_JS_COUNTER.toString()),
    )
  }

  @Test
  fun rejectsOverflowAndValuesThatCannotBeRepresentedExactlyInJavaScript() {
    assertNull(XrayInterop.parseCounter(Long.MAX_VALUE))
    assertNull(XrayInterop.parseCounter("9223372036854775807"))
    assertNull(XrayInterop.parseCounter("9007199254740992"))
    assertNull(XrayInterop.parseCounter(Double.POSITIVE_INFINITY))
    assertNull(XrayInterop.parseCounter(1.5))
    assertNull(XrayInterop.parseCounter(-1L))
  }
}
