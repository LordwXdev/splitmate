package com.ndhusurvivors.splitmate

import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/** An error from the server, or "cannot reach the server". status is the HTTP code (0 = no connection). */
class ApiException(message: String, val status: Int = 0) : Exception(message)

/**
 * Talks to the SplitMate REST API.
 * Every response looks like { "ok": true, "data": ... } or { "ok": false, "error": { "code", "message" } }.
 * Call these functions from a background thread, never from the UI thread.
 */
object Api {
    /** On the Android emulator, 10.0.2.2 is the PC that runs the emulator. */
    const val DEFAULT_SERVER = "http://10.0.2.2:3000"

    @Volatile var server: String = DEFAULT_SERVER
    @Volatile var token: String? = null

    /** Sends one request and returns the "data" part of the response. */
    fun call(method: String, path: String, body: JSONObject? = null): Any? {
        val conn = try {
            URL(server.trimEnd('/') + "/api" + path).openConnection() as HttpURLConnection
        } catch (e: Exception) {
            throw ApiException("The server address is not valid: $server")
        }
        try {
            conn.requestMethod = method
            conn.connectTimeout = 8000
            conn.readTimeout = 8000
            conn.setRequestProperty("Accept", "application/json")
            token?.let { conn.setRequestProperty("Authorization", "Bearer $it") }
            if (body != null) {
                conn.doOutput = true
                conn.setRequestProperty("Content-Type", "application/json; charset=utf-8")
                conn.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            }

            val status = conn.responseCode
            val stream = if (status in 200..299) conn.inputStream else conn.errorStream
            val text = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""

            val json = try {
                JSONObject(text)
            } catch (e: JSONException) {
                throw ApiException("Unexpected answer from the server (HTTP $status)", status)
            }
            if (!json.optBoolean("ok")) {
                val message = json.optJSONObject("error")?.optString("message")
                throw ApiException(if (message.isNullOrBlank()) "Request failed (HTTP $status)" else message, status)
            }
            return if (json.isNull("data")) null else json.get("data")
        } catch (e: IOException) {
            throw ApiException("Cannot reach the server at $server. Is it running?")
        } finally {
            conn.disconnect()
        }
    }

    fun obj(method: String, path: String, body: JSONObject? = null): JSONObject =
        call(method, path, body) as? JSONObject ?: JSONObject()

    fun arr(method: String, path: String, body: JSONObject? = null): JSONArray =
        call(method, path, body) as? JSONArray ?: JSONArray()

    // ---------- endpoints used by the app ----------

    fun login(email: String, password: String): JSONObject =
        obj("POST", "/auth/login", JSONObject().put("email", email).put("password", password))

    fun register(name: String, email: String, password: String): JSONObject =
        obj("POST", "/auth/register", JSONObject().put("name", name).put("email", email).put("password", password))

    fun logout() { call("POST", "/auth/logout") }

    fun me(): JSONObject = obj("GET", "/users/me")

    fun groups(): JSONArray = arr("GET", "/groups")

    fun createGroup(name: String): JSONObject = obj("POST", "/groups", JSONObject().put("name", name))

    fun group(groupId: Int): JSONObject = obj("GET", "/groups/$groupId")

    fun addMember(groupId: Int, email: String): JSONObject =
        obj("POST", "/groups/$groupId/members", JSONObject().put("email", email))

    fun expenses(groupId: Int): JSONArray = arr("GET", "/groups/$groupId/expenses")

    fun addExpense(groupId: Int, expense: JSONObject): JSONObject =
        obj("POST", "/groups/$groupId/expenses", expense)

    fun deleteExpense(expenseId: Int) { call("DELETE", "/expenses/$expenseId") }

    fun balances(groupId: Int): JSONObject = obj("GET", "/groups/$groupId/balances")

    fun recordPayment(groupId: Int, toUserId: Int, amount: Int, date: String): JSONObject =
        obj(
            "POST", "/groups/$groupId/payments",
            JSONObject().put("toUserId", toUserId).put("amount", amount).put("date", date)
        )

    fun categories(): JSONArray = arr("GET", "/categories")
}
