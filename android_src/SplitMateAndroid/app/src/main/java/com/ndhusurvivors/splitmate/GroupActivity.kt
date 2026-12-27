package com.ndhusurvivors.splitmate

import android.app.AlertDialog
import android.content.Intent
import android.graphics.Typeface
import android.os.Bundle
import android.text.InputType
import android.view.Gravity
import android.view.Menu
import android.view.MenuItem
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import org.json.JSONArray
import org.json.JSONObject

/** One group: balances, who should pay who, and the list of expenses. */
class GroupActivity : BaseActivity() {

    private class GroupData(val group: JSONObject, val balances: JSONObject, val expenses: JSONArray)

    private var groupId = 0
    private var loading = false

    private lateinit var membersText: TextView
    private lateinit var balanceList: LinearLayout
    private lateinit var settleList: LinearLayout
    private lateinit var expenseList: LinearLayout

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_group)

        groupId = intent.getIntExtra("groupId", 0)
        title = intent.getStringExtra("groupName") ?: "Group"

        membersText = findViewById(R.id.membersText)
        balanceList = findViewById(R.id.balanceList)
        settleList = findViewById(R.id.settleList)
        expenseList = findViewById(R.id.expenseList)

        findViewById<Button>(R.id.addExpenseButton).setOnClickListener {
            startActivity(Intent(this, AddExpenseActivity::class.java).putExtra("groupId", groupId))
        }
        findViewById<Button>(R.id.addMemberButton).setOnClickListener { askAddMember() }

        enableAutoRefresh(10)
    }

    override fun onResume() {
        super.onResume()
        load()
    }

    override fun onAutoRefresh() = load()

    private fun load() {
        if (loading) return
        loading = true
        runAsync({
            GroupData(Api.group(groupId), Api.balances(groupId), Api.expenses(groupId))
        }) { data ->
            loading = false
            show(data)
        }
    }

    override fun onError(e: Exception) {
        loading = false
        super.onError(e)
    }

    // ---------- drawing the screen ----------

    private fun show(data: GroupData) {
        title = data.group.optString("name", title.toString())

        val members = data.group.optJSONArray("members") ?: JSONArray()
        val names = (0 until members.length()).map { members.getJSONObject(it).getString("name") }
        membersText.text = "Members: " + names.joinToString(", ")

        // Balances
        balanceList.removeAllViews()
        val balances = data.balances.optJSONArray("balances") ?: JSONArray()
        for (i in 0 until balances.length()) {
            val b = balances.getJSONObject(i)
            val net = b.optInt("net")
            val who = if (b.optInt("userId") == Session.userId) "${b.getString("name")} (you)" else b.getString("name")
            val status = when {
                net > 0 -> "is owed ${money(net)}"
                net < 0 -> "owes ${money(-net)}"
                else -> "settled up"
            }
            val color = when {
                net > 0 -> R.color.owed
                net < 0 -> R.color.owes
                else -> R.color.muted
            }
            balanceList.addView(row(who, "Paid ${money(b.optInt("paid"))} · Share ${money(b.optInt("share"))}", status, color))
        }

        // Suggested payments
        settleList.removeAllViews()
        val settlements = data.balances.optJSONArray("settlements") ?: JSONArray()
        if (settlements.length() == 0) {
            settleList.addView(note("Everyone is settled up."))
        }
        for (i in 0 until settlements.length()) {
            val s = settlements.getJSONObject(i)
            val from = s.getJSONObject("from")
            val to = s.getJSONObject("to")
            val amount = s.getInt("amount")
            val iPay = from.getInt("id") == Session.userId
            val line = "${from.getString("name")} pays ${to.getString("name")}"
            val view = row(line, if (iPay) "Tap to record this payment" else "", money(amount), R.color.text)
            if (iPay) view.setOnClickListener { askRecordPayment(to.getInt("id"), to.getString("name"), amount) }
            settleList.addView(view)
        }

        // Expenses
        expenseList.removeAllViews()
        if (data.expenses.length() == 0) {
            expenseList.addView(note("No expenses yet. Tap \"Add expense\"."))
        }
        for (i in 0 until data.expenses.length()) {
            val e = data.expenses.getJSONObject(i)
            val payer = e.optJSONObject("paidBy")?.optString("name") ?: "?"
            val shares = e.optJSONArray("shares")?.length() ?: 0
            val details = "${e.getString("date")} · ${e.optString("category")} · $payer paid · split $shares ways"
            val view = row(e.getString("description"), details, money(e.getInt("amount")), R.color.text)
            view.setOnLongClickListener {
                askDeleteExpense(e.getInt("id"), e.getString("description"))
                true
            }
            expenseList.addView(view)
        }
        if (data.expenses.length() > 0) expenseList.addView(note("Long-press an expense to delete it."))
    }

    /** A white card with a title, a small line under it, and a value on the right. */
    private fun row(title: String, subtitle: String, value: String, valueColor: Int): View {
        val card = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundResource(R.drawable.card)
            setPadding(dp(14), dp(12), dp(14), dp(12))
        }
        val left = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        left.addView(TextView(this).apply {
            text = title
            textSize = 16f
            setTypeface(typeface, Typeface.BOLD)
            setTextColor(getColor(R.color.text))
        })
        if (subtitle.isNotEmpty()) {
            left.addView(TextView(this).apply {
                text = subtitle
                textSize = 13f
                setTextColor(getColor(R.color.muted))
            })
        }
        card.addView(left, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        card.addView(TextView(this).apply {
            text = value
            textSize = 15f
            setTypeface(typeface, Typeface.BOLD)
            setTextColor(getColor(valueColor))
            setPadding(dp(8), 0, 0, 0)
        })

        val params = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT
        )
        params.bottomMargin = dp(8)
        card.layoutParams = params
        return card
    }

    private fun note(message: String): TextView = TextView(this).apply {
        text = message
        setTextColor(getColor(R.color.muted))
        setPadding(dp(4), dp(4), dp(4), dp(8))
    }

    // ---------- actions ----------

    private fun askAddMember() {
        val input = EditText(this).apply {
            hint = "Their email, e.g. dave@example.com"
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS
        }
        AlertDialog.Builder(this)
            .setTitle("Add member")
            .setMessage("They must already have a SplitMate account.")
            .setView(input)
            .setPositiveButton("Add") { _, _ ->
                val email = input.text.toString().trim()
                if (email.isEmpty()) {
                    toast("Please enter an email")
                } else {
                    runAsync({ Api.addMember(groupId, email) }) { member ->
                        toast("${member.optString("name")} was added")
                        load()
                    }
                }
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    private fun askRecordPayment(toUserId: Int, toName: String, amount: Int) {
        AlertDialog.Builder(this)
            .setTitle("Record payment")
            .setMessage("Did you pay $toName ${money(amount)}?")
            .setPositiveButton("Yes, I paid") { _, _ ->
                runAsync({ Api.recordPayment(groupId, toUserId, amount, today()) }) {
                    toast("Payment recorded")
                    load()
                }
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    private fun askDeleteExpense(expenseId: Int, description: String) {
        AlertDialog.Builder(this)
            .setTitle("Delete expense")
            .setMessage("Delete \"$description\"?")
            .setPositiveButton("Delete") { _, _ ->
                runAsync({ Api.deleteExpense(expenseId) }) {
                    toast("Expense deleted")
                    load()
                }
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    // ---------- menu ----------

    override fun onCreateOptionsMenu(menu: Menu): Boolean {
        menu.add(0, MENU_REFRESH, 0, "Refresh")
        return true
    }

    override fun onOptionsItemSelected(item: MenuItem): Boolean {
        if (item.itemId == MENU_REFRESH) {
            load()
            return true
        }
        return super.onOptionsItemSelected(item)
    }

    companion object {
        private const val MENU_REFRESH = 1
    }
}
