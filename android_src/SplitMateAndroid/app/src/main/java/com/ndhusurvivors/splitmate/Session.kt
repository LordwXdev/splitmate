package com.ndhusurvivors.splitmate

import android.content.Context

/** Remembers the server address and the logged-in user between app starts. */
object Session {
    private const val PREFS = "splitmate"

    var userId: Int = 0
    var userName: String = ""
    var userEmail: String = ""

    val isLoggedIn: Boolean get() = Api.token != null

    /** Loads the saved values into Api and Session. Call it when the app starts. */
    fun load(context: Context) {
        val p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        Api.server = p.getString("server", Api.DEFAULT_SERVER) ?: Api.DEFAULT_SERVER
        Api.token = p.getString("token", null)
        userId = p.getInt("userId", 0)
        userName = p.getString("userName", "") ?: ""
        userEmail = p.getString("userEmail", "") ?: ""
    }

    fun saveServer(context: Context, server: String) {
        Api.server = server
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("server", server).apply()
    }

    fun saveLogin(context: Context, token: String, id: Int, name: String, email: String) {
        Api.token = token
        userId = id
        userName = name
        userEmail = email
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString("token", token)
            .putInt("userId", id)
            .putString("userName", name)
            .putString("userEmail", email)
            .apply()
    }

    fun clear(context: Context) {
        Api.token = null
        userId = 0
        userName = ""
        userEmail = ""
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .remove("token").remove("userId").remove("userName").remove("userEmail")
            .apply()
    }
}
